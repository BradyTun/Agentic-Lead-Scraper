import json
from time import sleep

import httpx
import pytest

from bradys_scraper import settings
from bradys_scraper.research.contracts import SearchQuery
from bradys_scraper.integrations.openrouter import OpenRouter
from bradys_scraper.sources.open_directory import OpenDirectory
from bradys_scraper.sources.fsa import FSASource
from bradys_scraper.integrations.http import ToolError, checked_json
from bradys_scraper.sources.previews import places_preview


def test_public_directory_normalizes_provider_reference_links():
    def response(request):
        assert request.url.host == "query.wikidata.org"
        return httpx.Response(200, json={"results": {"bindings": [{
            "item": {"value": "http://www.wikidata.org/entity/Q19675"}, "name": {"value": "Louvre Museum"},
            "maps": {"value": "13363865620386383060"}, "linkedin": {"value": "musee-du-louvre"},
        }]}})

    with httpx.Client(transport=httpx.MockTransport(response)) as client:
        directory = OpenDirectory(client)
        page = directory.search(SearchQuery(category="museum", location="Paris"), None, 1)
    louvre = next(record for record in page.records if record.external_id == "Q19675")
    facts = {fact.key: fact for fact in louvre.facts}
    assert facts["maps_listing"].value == "https://www.google.com/maps?cid=13363865620386383060"
    assert facts["linkedin_page"].value == "https://www.linkedin.com/company/musee-du-louvre"
    assert not facts["maps_listing"].model and not facts["linkedin_page"].model
    assert "public query" in louvre.attribution


def test_fsa_lookup_pagination_and_field_allowlist(monkeypatch):
    monkeypatch.setattr(settings, "FSA_INTERVAL", 0)
    requests = []
    company = {"BusinessName": "Cedar Restaurant", "BusinessType": "Restaurant/Cafe/Canteen", "FHRSID": 22,
               "LocalAuthorityName": "Manchester", "AddressLine1": "Example street", "PostCode": "M1 1AA",
               "RatingValue": "3", "LocalAuthorityEmailAddress": "not-for-retention@example.test"}

    def response(request):
        requests.append(request)
        assert request.headers["x-api-version"] == "2"
        if request.url.path == "/Authorities/basic":
            payload = {"authorities": [{"LocalAuthorityId": 415, "Name": "Manchester"}]}
        elif request.url.path == "/BusinessTypes/basic":
            payload = {"businessTypes": [{"BusinessTypeId": 1, "BusinessTypeName": "Restaurant/Cafe/Canteen"}]}
        elif request.url.path == "/Establishments":
            assert request.url.params["pageSize"] == "20"
            assert request.url.params["localAuthorityId"] == "415"
            payload = {"establishments": [company, {**company, "FHRSID": 23, "PostCode": ""}],
                       "meta": {"totalPages": 2}}
        else:
            payload = company
        return httpx.Response(200, json=payload)

    with httpx.Client(transport=httpx.MockTransport(response)) as http:
        source = FSASource(http)
        query = SearchQuery(category="restaurant", location="Manchester")
        page = source.search(query, None, 2)
        assert page.cursor == "2" and len(page.records) == 1
        assert source.search(query, page.cursor, 2).cursor is None
        assert source.retrieve("22", 2).source_url == "https://ratings.food.gov.uk/business/22"
        assert {fact.key for fact in page.records[0].facts} == {"industry", "geography"}
        assert len(requests) == source.request_count == 5


def test_places_preview_is_disabled_and_uses_a_bounded_mask_when_enabled(monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_APPROVED", False)
    with pytest.raises(ToolError, match="disabled"):
        places_preview(None, "Restaurants in Manchester")
    monkeypatch.setattr(settings, "GOOGLE_APPROVED", True)
    monkeypatch.setattr(settings, "GOOGLE_KEY", "mock-only")

    def response(request):
        fields = request.headers["X-Goog-FieldMask"]
        assert "places.displayName" in fields and "nextPageToken" in fields and "*" not in fields
        body = json.loads(request.content)
        assert body["pageToken"] == "next"
        return httpx.Response(200, json={"places": [{"id": "example", "displayName": {"text": "Example"},
                                                   "rating": 5, "reviews": [{"text": "Restricted"}]}]})

    with httpx.Client(transport=httpx.MockTransport(response)) as http:
        result = places_preview(http, "Restaurants in Manchester", "next")
        assert result["places"] == [{"id": "example", "displayName": {"text": "Example"}}]


def test_source_retry_and_external_deadline():
    with pytest.raises(ToolError) as failure:
        checked_json(lambda **_: httpx.Response(429, headers={"Retry-After": "12"}), 1, "Example")
    assert failure.value.code == "rate_limit" and failure.value.retry_after == 12
    with pytest.raises(ToolError) as timed_out:
        checked_json(lambda **_: sleep(0.15), 0.01, "Example")
    assert timed_out.value.code == "timeout"


def test_model_tool_schema_and_usage(monkeypatch):
    monkeypatch.setattr(settings, "MODEL_KEY", "mock-only")
    def response(request):
        data = json.loads(request.content)
        assert data["provider"]["require_parameters"]
        assert data["model"] == settings.MODEL
        assert data["max_tokens"] == 400
        assert [tool["function"]["name"] for tool in data["tools"]] == ["search"]
        return httpx.Response(200, json={"id": "example-usage",
            "usage": {"prompt_tokens": 1000, "completion_tokens": 50, "cost": 0.000078},
            "choices": [{"finish_reason": "tool_calls", "message": {"tool_calls": [{
                "function": {"name": "search", "arguments": json.dumps({"source": "fsa", "category": "restaurant",
                "keyword": "", "reason": "Local restaurants."})}}]}}]})
    with httpx.Client(transport=httpx.MockTransport(response)) as http:
        model = OpenRouter(http)
        request = model.request("plan", {"goal": "Find prospects"}, ["search"])
        result = model.execute(request, 2)
        assert result.error is None and result.value[0] == "search"
        assert result.receipt.cost == 78
        assert request.reserved > result.receipt.cost
