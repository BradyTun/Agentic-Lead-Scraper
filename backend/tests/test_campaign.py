from io import BytesIO
from time import time
from xml.etree import ElementTree
from zipfile import ZipFile

import httpx
import pytest
from sqlalchemy import select

from bradys_scraper import settings
from bradys_scraper.persistence.models import Evidence, Lead, Run, Usage
from bradys_scraper.persistence.database import transaction
from bradys_scraper.integrations.openrouter import ModelResult, OpenRouter, Receipt
from bradys_scraper.research.qualification import deterministic_states, score
from bradys_scraper.persistence.repository import evidence_for, ingest
from bradys_scraper.sources.contracts import Capability, Fact, Record
from bradys_scraper.sources.fsa import FSASource
from bradys_scraper.integrations.http import ToolError
from bradys_scraper.sources.registry import adapters
from bradys_scraper.research.worker import ResearchWorker

from conftest import campaign, control, drain


@pytest.mark.parametrize(("location", "observed", "status"), [
    ("Yangon, Myanmar", " YANGON ", "supported"),
    ("Yangon", "Yangon, Myanmar", "supported"),
    ("Yangon, Myanmar", "Mandalay, Myanmar", "mismatch"),
    ("Cambridge, United Kingdom", "Cambridge, United States", "mismatch"),
])
def test_geography_scoring_accepts_city_only_evidence(location, observed, status):
    snapshot = {"location": location, "icp": {"company_size": "Any size"}}
    evidence = [{"id": "location-evidence", "field": "geography", "value": observed}]

    assert deterministic_states(snapshot, evidence, replay=False)["geography"] == {
        "status": status, "evidence_ids": ["location-evidence"],
    }


def test_scoring_surfaces_limited_positive_evidence_as_an_early_match():
    snapshot = {
        "location": "Yangon, Myanmar", "minimum_score": 70, "weights": {},
        "icp": {"categories": ["restaurant"], "disqualifiers": [], "company_size": "Any size", "criteria": [
            {"key": "geography", "label": "Geography", "weight": 25, "required": True},
            {"key": "industry", "label": "Industry", "weight": 75, "required": True},
        ]},
    }
    evidence = [{"id": "city", "field": "geography", "value": "Yangon"}]
    assert score(snapshot, evidence)["status"] == "Early Match"
    assert score(snapshot, evidence + [{"id": "type", "field": "industry", "value": "restaurant"}])["status"] == "Qualified"
    assert score(snapshot, [{"id": "city", "field": "geography", "value": "Mandalay"}])["status"] == "Rejected"


def test_profile_requires_approval_and_approved_versions_are_immutable(client):
    example = client.post("/api/examples/pos").json()
    icp_id = example["icp"]["id"]
    payload = {"name": "Draft", "icp_id": icp_id, "location": "Manchester", "sources": ["open_directory"]}
    assert client.post("/api/campaigns", json=payload).status_code == 409
    assert client.post(f"/api/icps/{icp_id}/approve").status_code == 200
    assert client.patch(f"/api/icps/{icp_id}", json=example["icp"]["data"]).status_code == 409
    version = client.post(f"/api/profiles/{example['profile']['id']}/icps", json={"assisted": False}).json()
    assert version["version"] == 2 and version["approved_at"] is None
    assert client.post("/api/campaigns", json=payload).status_code == 201


@pytest.mark.parametrize(("scenario", "expected_first"), [("pos", "google_maps"), ("hr", "linkedin")])
def test_replay_is_adaptive_and_grounded(client, scenario, expected_first):
    draft = campaign(client, scenario)
    launched = control(client, draft["id"], "launch")
    result = drain(client, launched)
    assert result["state"] == "Awaiting Review"
    assert result["qualified"] >= 3
    assert result["usage"]["charged_usd"] == 0
    decisions = [item for item in result["events"] if item["kind"] == "decision"]
    assert decisions[0]["source"] == expected_first
    assert any(item["action"] == "retrieve" for item in decisions)
    assert len({item["action"] for item in decisions}) >= 3
    results = client.get(f"/api/campaigns/{draft['id']}/leads").json()
    qualified = [item for item in results["leads"] if item["status"] == "Qualified"]
    for lead in qualified:
        detail = client.get(f"/api/leads/{lead['id']}").json()
        evidence = {item["id"] for item in detail["evidence"]}
        assert detail["result"]["coverage"] >= 70
        for item in detail["result"]["criteria"]:
            assert set(item["evidence_ids"]) <= evidence
            if item["required"]:
                assert item["status"] == "supported" and item["evidence_ids"]
    if scenario == "pos":
        assert decisions[0]["category"] == "fine dining"
        assert next(item for item in decisions[1:] if item["action"] == "search")["category"] != "fine dining"
        mill = next(item for item in qualified if "Mill & Ember" in item["name"])
        assert mill["branches"] == 2
        assert set(mill["sources"]) == {"linkedin", "google_maps"}
        assert results["duplicates"]
        match = results["duplicates"][0]
        assert client.post(f"/api/duplicates/{match['id']}", json={"decision": "merge"}).json()["status"] == "merged"
        assert len(client.get(f"/api/campaigns/{draft['id']}/leads").json()["leads"]) == len(results["leads"]) - 1
    feedback = client.post(f"/api/leads/{qualified[0]['id']}/feedback", json={"disposition": "accepted", "note": "Matches the ICP."}).json()
    assert feedback["feedback"]["disposition"] == "accepted"
    assert control(client, draft["id"], "complete")["state"] == "Completed"


@pytest.mark.parametrize(("config", "reason"), [({"max_iterations": 1}, "iteration_limit"), ({"target_count": 1}, "target_met")])
def test_application_stops_at_limits(client, config, reason):
    draft = campaign(client, **config)
    result = drain(client, control(client, draft["id"], "launch"))
    assert result["stop_reason"] == reason


def test_pause_resume_cancel_and_replay_cursor(client):
    draft = campaign(client)
    launched = control(client, draft["id"], "launch")
    start = launched["events"][0]["id"]
    worker = ResearchWorker()
    assert worker.tick()
    paused = control(client, draft["id"], "pause")
    assert paused["state"] == "Paused" and not worker.tick()
    resumed = control(client, draft["id"], "resume")
    assert resumed["deadline"] == launched["deadline"]
    assert control(client, draft["id"], "cancel")["state"] == "Cancelled"
    assert not worker.tick()
    response = client.get(f"/api/runs/{launched['run_id']}/events", headers={"Last-Event-ID": str(start)})
    assert "event: settled" in response.text
    assert all(int(line[4:]) > start for line in response.text.splitlines() if line.startswith("id: "))


def test_expired_pause_is_closed_without_dispatch(client):
    draft = campaign(client)
    launched = control(client, draft["id"], "launch")
    control(client, draft["id"], "pause")
    with transaction() as session:
        session.get(Run, launched["run_id"]).deadline = time() - 1
    worker = ResearchWorker()
    assert not worker.tick()
    state = client.get(f"/api/campaigns/{draft['id']}").json()
    assert state["stop_reason"] == "time_limit" and not state["usage"]["model_calls"]


def test_excel_filters_ranked_results_and_writes_formula_like_notes_as_text(client):
    draft = campaign(client, target_count=1)
    drain(client, control(client, draft["id"], "launch"))
    results = client.get(f"/api/campaigns/{draft['id']}/leads").json()["leads"]
    lead = next(item for item in results if item["status"] == "Qualified")
    assert client.post(f"/api/leads/{lead['id']}/feedback",
                       json={"disposition": "accepted", "note": "=1+1"}).status_code == 200
    response = client.get(f"/api/campaigns/{draft['id']}/leads.xlsx",
                          params={"status": "Qualified", "query": lead["name"]})
    assert response.status_code == 200
    assert ".xlsx" in response.headers["content-disposition"]
    with ZipFile(BytesIO(response.content)) as archive:
        xml = ElementTree.fromstring(archive.read("xl/worksheets/sheet1.xml"))
    ns = {"x": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    rows = xml.findall(".//x:row", ns)
    assert len(rows) == 2
    assert rows[1].find("x:c[@r='A2']/x:is/x:t", ns).text == lead["name"]
    assert rows[1].find("x:c[@r='L2']/x:is/x:t", ns).text == "=1+1"
    assert xml.find(".//x:f", ns) is None


def test_zero_budget_blocks_model_dispatch(client, monkeypatch):
    monkeypatch.setattr(settings, "MODEL_KEY", "mock-key-value")
    model = OpenRouter()

    def unexpected(*_args):
        pytest.fail("A paid request was dispatched.")

    monkeypatch.setattr(model, "execute", unexpected)
    draft = campaign(client, mode="model_fixture", budget_usd=0)
    result = drain(client, control(client, draft["id"], "launch"), ResearchWorker(model=model))
    assert result["stop_reason"] == "budget_limit"
    assert result["usage"]["model_calls"] == 0


def test_recovers_unknown_paid_request_without_releasing_its_reservation(client, monkeypatch):
    monkeypatch.setattr(settings, "MODEL_KEY", "mock-key-value")
    draft = campaign(client, mode="model_fixture", budget_usd=0.00001)
    launched = control(client, draft["id"], "launch")
    worker = ResearchWorker()
    run_id, lease = worker.claim()
    attempt_id, _ = worker.begin_attempt(run_id, lease, "openrouter", "plan", reserved=5)
    with transaction() as session:
        session.get(Run, run_id).lease_until = time() - 1
    result = drain(client, launched, worker)
    assert result["stop_reason"] == "budget_limit"
    assert result["usage"]["reserved_usd"] == 0.000005
    assert any(item["kind"] == "recovery" for item in result["events"])
    with transaction() as session:
        assert session.get(Usage, attempt_id).status == "unknown"


def test_actual_tool_loop_dispatches_model_decision_and_records_receipt(client, monkeypatch):
    monkeypatch.setattr(settings, "MODEL_KEY", "mock-key-value")
    model = OpenRouter()
    requests = []

    def response(request, _timeout):
        requests.append(request)
        action = ("search", {"source": "google_maps", "category": "restaurant", "keyword": "", "reason": "Matching category."})
        return ModelResult(action, Receipt(2, 3, 104, 25, "example-generation"))

    monkeypatch.setattr(model, "execute", response)
    draft = campaign(client, mode="model_fixture", target_count=1)
    result = drain(client, control(client, draft["id"], "launch"), ResearchWorker(model=model))
    assert result["stop_reason"] == "target_met"
    assert len(requests) == 1 and requests[0].purpose == "plan"
    assert result["usage"]["charged_usd"] == 0.000002
    with transaction() as session:
        attempt = session.scalar(select(Usage).where(Usage.operation == "plan"))
        assert attempt.request_id == "example-generation"
        assert attempt.rates["model"] == requests[0].body["model"]


def test_rates_trigger_source_switch(client, monkeypatch):
    registry = adapters(include_fixtures=True)
    def throttled(*_):
        raise ToolError("rate_limit", "Fixture rate limit.", 2)
    monkeypatch.setattr(registry["google_maps"], "search", throttled)
    draft = campaign(client, target_count=1)
    result = drain(client, control(client, draft["id"], "launch"), ResearchWorker(sources=registry))
    assert result["stop_reason"] == "target_met"
    decisions = [event for event in result["events"] if event["kind"] == "decision" and event["action"] == "search"]
    assert [item["source"] for item in decisions[:2]] == ["google_maps", "linkedin"]


def test_new_adapter_permissions_apply_before_storage_and_model_use(client):
    draft = campaign(client)
    launched = control(client, draft["id"], "launch")
    capability = Capability("contract_fixture", "Contract fixture", "fixture", ("restaurant",),
                            ("industry", "geography"), "Synthetic test")
    record = Record("a", "Example Cafe", "company", "Manchester", None, None, "Test data", (
        Fact("industry", "restaurant"),
        Fact("geography", "Manchester", model=False),
        Fact("problem", "Restricted raw fact", store=False),
    ))
    with transaction() as session:
        run = session.get(Run, launched["run_id"])
        ingest(session, run, capability, [record])
        lead = session.scalar(select(Lead).where(Lead.run_id == run.id))
        assert {item["field"] for item in evidence_for(session, lead)} == {"industry", "geography"}
        assert {item["field"] for item in evidence_for(session, lead, "model")} == {"industry"}
        assert session.scalar(select(Evidence).where(Evidence.value == "Restricted raw fact")) is None


def test_live_campaign_consumes_fsa_contract_and_retains_only_company_facts(client, monkeypatch):
    monkeypatch.setattr(settings, "MODEL_KEY", "mock-key-value")
    monkeypatch.setattr(settings, "FSA_INTERVAL", 0)
    def fixture_response(request):
        payloads = {
            "/Authorities/basic": {"authorities": [{"LocalAuthorityId": 415, "Name": "Manchester"}]},
            "/BusinessTypes/basic": {"businessTypes": [{"BusinessTypeId": 1, "BusinessTypeName": "Restaurant/Cafe/Canteen"}]},
            "/Establishments": {"establishments": [
                {"FHRSID": 431, "BusinessName": "Example Test Kitchen", "BusinessType": "Restaurant/Cafe/Canteen",
                 "LocalAuthorityName": "Manchester", "AddressLine1": "Private street test marker", "PostCode": "M1 1AA",
                 "RatingValue": "Private score test marker"},
            ], "meta": {"totalPages": 1}},
        }
        return httpx.Response(200, json=payloads[request.url.path])
    model = OpenRouter()
    monkeypatch.setattr(model, "execute", lambda *_: ModelResult(
        ("search", {"source": "fsa", "category": "restaurant", "keyword": "", "reason": "Find registered restaurants."}),
        Receipt(2, 3, 104, 25, "example-generation")))
    with httpx.Client(transport=httpx.MockTransport(fixture_response)) as provider:
        draft = campaign(client, sources=["fsa"], mode="live", target_count=1)
        result = drain(client, control(client, draft["id"], "launch"), ResearchWorker({"fsa": FSASource(provider)}, model))
    assert result["stop_reason"] == "target_met"
    assert result["usage"]["source_api_calls"] == 3
    leads = client.get(f"/api/campaigns/{draft['id']}/leads").json()["leads"]
    detail = client.get(f"/api/leads/{leads[0]['id']}").json()
    assert detail["records"][0]["mode"] == "live"
    assert {item["field"] for item in detail["evidence"]} == {"industry", "geography"}
    assert "Private" not in str(detail)
