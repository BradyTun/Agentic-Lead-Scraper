from email.message import Message
import socket

import httpx
import pytest

from bradys_scraper import settings
from bradys_scraper.integrations import openrouter as model
from bradys_scraper.sources import website as website_source
from bradys_scraper.api import models, platforms, source_config
from bradys_scraper.research.contracts import SearchQuery
from bradys_scraper.persistence.models import Run
from bradys_scraper.persistence.database import transaction
from bradys_scraper.sources.live_directories import GLEIF, OpenStreetMap
from bradys_scraper.sources.geoapify import MapListings
from bradys_scraper.demo.seed import seed
from bradys_scraper.sources.previews import linkedin_company_search
from bradys_scraper.integrations.http import ToolError
from bradys_scraper.sources.registry import adapters
from bradys_scraper.sources.previews import linkedin_preview
from bradys_scraper.research.worker import ResearchWorker

from conftest import campaign, control, drain


DIRECTORY = """<script type="application/ld+json">
{"@type":"ItemList","itemListElement":[
{"item":{"@type":"Restaurant","name":"Sample Restaurant",
"address":{"addressLocality":"Manchester"},"url":"https://sample.example"}},
{"item":{"@type":"Person","name":"Excluded person"}}]}
</script>"""


def test_new_campaigns_only_offer_live_sources(client, monkeypatch):
    monkeypatch.setattr(source_config, "registry", adapters())
    assert all(source["mode"] == "live" for source in client.get("/api/sources").json()["sources"])
    icp = client.post("/api/examples/pos").json()["icp"]["id"]
    client.post(f"/api/icps/{icp}/approve")
    response = client.post("/api/campaigns", json={"name": "Unavailable", "icp_id": icp, "location": "Manchester",
                                                   "mode": "replay", "sources": ["google_maps"]})
    assert response.status_code == 422


def test_custom_source_persists_and_deduplicates_with_openstreetmap(client, monkeypatch):
    monkeypatch.setattr(website_source, "fetch_directory", lambda url, _: (url, DIRECTORY))
    response = client.post("/api/custom-sources", json={"name": "Membership directory", "url": "https://directory.example/list"})
    assert response.status_code == 201
    key = response.json()["provider"]
    assert any(row["provider"] == key for row in client.get("/api/sources").json()["sources"])
    assert client.post("/api/custom-sources", json={"name": "Duplicate URL", "url": "https://directory.example/list#top"}).status_code == 409

    def overpass(request):
        if '["amenity"="restaurant"]' not in request.url.params["data"]:
            return httpx.Response(200, json={"elements": []})
        return httpx.Response(200, json={"elements": [
            {"type": "node", "id": 123, "tags": {"name": "Sample Restaurant", "website": "https://www.sample.example"}},
        ]})

    draft = campaign(client, mode="live", sources=[key, "openstreetmap"], model="none", target_count=10)
    with httpx.Client(transport=httpx.MockTransport(overpass)) as provider:
        worker = ResearchWorker(sources={"openstreetmap": OpenStreetMap(provider)})
        result = drain(client, control(client, draft["id"], "launch"), worker)
    assert result["state"] == "Awaiting Review"
    leads = client.get(f"/api/campaigns/{draft['id']}/leads").json()["leads"]
    assert len(leads) == 1
    assert set(leads[0]["sources"]) == {key, "openstreetmap"}
    assert leads[0]["source_names"][key] == "Membership directory"
    assert leads[0]["exportable"] is False


def test_website_rules_address_validation_and_static_listings(monkeypatch):
    for invalid in ("http://127.0.0.1", "http://localhost", "http://public.example:8080", "https://www.linkedin.com/company/example"):
        with pytest.raises(ToolError):
            website_source.public_url(invalid)
    monkeypatch.setattr(socket, "getaddrinfo", lambda *_args, **_kwargs: [
        (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("169.254.169.254", 80)),
    ])
    with pytest.raises(ToolError, match="resolves"):
        website_source.addresses("public.example", 80)
    calls = []

    def fetch(url, _):
        calls.append(url)
        return 200, Message(), b"User-agent: *\nDisallow: /members\n"

    monkeypatch.setattr(website_source, "fetch", fetch)
    with pytest.raises(ToolError, match="disallow"):
        website_source.fetch_directory("https://public.example/members", 0)
    assert calls == ["https://public.example/robots.txt"]
    records = website_source.business_records(
        '<a class="member-name" href="/member/a"><b>North</b> &amp; Co</a><a href="/other">Other</a>',
        "https://public.example/members", "member-name",
    )
    assert [item.name for item in records] == ["North & Co"]
    assert not records[0].locality and not records[0].facts


def test_registry_and_linkedin_read_live_response_shapes(monkeypatch):
    lei = "12345678901234567890"

    def respond(request):
        if request.url.host == "api.gleif.org":
            assert request.url.params["filter[entity.addresses.city]"] == "Paris"
            return httpx.Response(200, json={"data": [{"id": lei, "attributes": {"entity": {
                "status": "ACTIVE", "legalName": {"name": "Example SA"}, "legalAddress": {"city": "Paris"},
            }}}], "links": {"next": "next"}})
        assert request.url.params["vanityName"] == "example"
        assert request.headers["authorization"] == "Bearer test-token"
        return httpx.Response(200, json={"elements": [{"localizedName": "Example Corp", "vanityName": "example"}]})

    monkeypatch.setattr(settings, "LINKEDIN_TOKEN", "test-token")
    with httpx.Client(transport=httpx.MockTransport(respond)) as provider:
        page = GLEIF(provider).search(SearchQuery(category="company", location="Paris, France"), None, 1)
        companies = linkedin_preview(provider, "example")["companies"]
    assert page.records[0].business_id == f"lei:{lei}" and page.cursor == "2"
    assert companies == [{"name": "Example Corp", "vanity_name": "example"}]


def test_model_selection_free_price_and_run_snapshot(client, monkeypatch):
    name = "provider/free-model:free"
    prices = {"model": name, "input": "0", "output": "0"}
    monkeypatch.setattr(settings, "MODEL_KEY", "test-token")
    monkeypatch.setattr(model, "model_catalog", lambda: {name: prices})
    draft = campaign(client, mode="live", sources=["open_directory"], model=name)
    result = control(client, draft["id"], "launch")
    assert result["run_model"] == name
    with transaction() as session:
        assert session.get(Run, result["run_id"]).snapshot["model_config"] == prices
    request = model.OpenRouter().request("plan", {"location": "Paris"}, model_config=prices)
    assert request.body["model"] == name and request.reserved == 0


def test_model_preference_can_be_saved_without_credentials(client, monkeypatch):
    monkeypatch.setattr(settings, "MODEL_KEY", "")
    options = client.get("/api/models").json()["models"]
    choice = next(option["model"] for option in options if option["model"] != settings.MODEL)
    draft = campaign(client, mode="live", sources=["open_directory"], model=choice)
    assert draft["model"] == choice
    response = client.post(f"/api/campaigns/{draft['id']}/control", json={"action": "launch"})
    assert response.status_code == 409
    assert client.get(f"/api/campaigns/{draft['id']}").json()["state"] == "Draft"


def test_workspace_model_default_is_validated_and_snapshotted(client, monkeypatch):
    chosen = "provider/model"
    rates = {"model": chosen, "input": "0.15", "output": "0.6"}
    monkeypatch.setattr(settings, "MODEL_KEY", "test-token")
    monkeypatch.setattr(model, "model_catalog", lambda: {chosen: rates})
    monkeypatch.setattr(models, "model_catalog", lambda: {chosen: rates})

    assert client.put("/api/models/default", json={"model": "unknown"}).status_code == 422
    assert client.put("/api/models/default", json={"model": chosen}).json() == {"default_model": chosen}
    assert client.get("/api/models").json()["default_model"] == chosen
    assert client.get("/api/sources").json()["model"] == chosen
    draft = campaign(client, mode="live", sources=["open_directory"])
    initial = control(client, draft["id"], "launch")
    assert initial["run_model"] == chosen
    assert client.put("/api/models/default", json={"model": settings.MODEL}).status_code == 200
    assert client.get(f"/api/campaigns/{draft['id']}").json()["run_model"] == chosen
    local = campaign(client, mode="live", sources=["open_directory"], model="none")
    assert control(client, local["id"], "launch")["run_model"] is None


def test_platform_only_campaign_uses_approved_yangon_search(client, monkeypatch):
    monkeypatch.setattr(settings, "GEOAPIFY_KEY", "")
    icp = client.post("/api/examples/pos").json()["icp"]["id"]
    client.post(f"/api/icps/{icp}/approve")
    payload = {"name": "Yangon research", "icp_id": icp, "location": "Yangon, Myanmar",
               "sources": [], "platform_sources": ["google_maps", "linkedin"]}
    draft = client.post("/api/campaigns", json=payload)
    assert draft.status_code == 201
    launched = control(client, draft.json()["id"], "launch")
    assert launched["state"] == "Awaiting Review" and launched["candidates"] == 0
    views = {view["provider"]: view for view in launched["platform_views"]}
    assert "Yangon" in views["google_maps"]["searches"][0]["query"]
    assert views["linkedin"]["searches"][0]["url"].startswith("https://www.linkedin.com/search/results/companies/")

    def places(_client, *, query, cursor):
        assert query == views["google_maps"]["searches"][0]["query"]
        assert cursor == "next"
        return {"places": [{"id": "place", "displayName": {"text": "Example cafe"}}]}

    monkeypatch.setattr(platforms, "places_preview", places)
    response = client.post(f"/api/campaigns/{launched['id']}/platforms/google_maps/results",
                           json={"search_index": 0, "cursor": "next"})
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    assert client.get(f"/api/campaigns/{launched['id']}/leads").json()["leads"] == []


def test_google_maps_selection_runs_ranked_research(client, monkeypatch):
    monkeypatch.setattr(settings, "GEOAPIFY_KEY", "geo-test")
    draft = campaign(client, mode="live", model="none", location="Yangon, Myanmar",
                     sources=[], platform_sources=["google_maps"], target_count=1)

    def respond(request):
        if request.url.path == "/v1/geocode/search":
            return httpx.Response(200, json={"results": [{"place_id": "yangon", "formatted": "Yangon, Myanmar"}]})
        return httpx.Response(200, json={"features": [{"properties": {
            "place_id": "place-1", "name": "Example Restaurant", "city": "Yangon City",
        }}]})

    with httpx.Client(transport=httpx.MockTransport(respond)) as provider:
        worker = ResearchWorker()
        worker.map_listings = MapListings(provider)
        launched = control(client, draft["id"], "launch")
        assert launched["state"] == "Planning" and launched["research_sources"] == ["google_maps"]
        result = drain(client, launched, worker)

    assert result["qualified"] == 1 and result["candidates"] == 1
    assert result["usage"]["source_api_calls"] == 2
    lead = client.get(f"/api/campaigns/{draft['id']}/leads").json()["leads"][0]
    assert lead["sources"] == ["google_maps"] and lead["status"] == "Qualified"


@pytest.mark.parametrize(("google_key", "google_status", "cursor", "hosts", "offset"), [
    ("google-test", 200, None, ["places.googleapis.com"], None),
    ("google-test", 503, None, ["places.googleapis.com", "api.geoapify.com", "api.geoapify.com"], 0),
    ("", 200, None, ["api.geoapify.com", "api.geoapify.com"], 0),
    ("google-test", 200, "geoapify:10", ["api.geoapify.com", "api.geoapify.com"], 10),
])
def test_campaign_places_fallback(monkeypatch, google_key, google_status, cursor, hosts, offset):
    monkeypatch.setattr(settings, "GOOGLE_APPROVED", True)
    monkeypatch.setattr(settings, "GOOGLE_KEY", google_key)
    monkeypatch.setattr(settings, "GEOAPIFY_KEY", "geo-test")
    calls = []

    def respond(request):
        calls.append(request.url.host)
        if request.url.host == "places.googleapis.com":
            return httpx.Response(google_status, json={"places": []})
        assert request.headers["x-api-key"] == "geo-test"
        assert "apiKey" not in request.url.params
        if request.url.path == "/v1/geocode/search":
            assert request.url.params["text"] == "Yangon, Myanmar"
            return httpx.Response(200, json={"results": [{"place_id": "yangon"}]})
        assert request.url.params["filter"] == "place:yangon"
        assert request.url.params["categories"] == "catering.restaurant"
        assert request.url.params["offset"] == str(offset)
        return httpx.Response(200, json={"features": [{"properties": {
            "place_id": str(index), "name": "Example Restaurant", "formatted": "Yangon, Myanmar",
        }} for index in range(10)]})

    with httpx.Client(transport=httpx.MockTransport(respond)) as provider:
        result = platforms.campaign_places(provider, "fine dining in Yangon, Myanmar", "Yangon, Myanmar", cursor)

    assert calls == hosts
    if offset is None:
        assert result["attribution"] == "Google Maps"
        assert result["places"] == []
    else:
        assert result["estimated_usd"] is None
        assert result["nextPageToken"] == f"geoapify:{offset + 10}"
        assert result["places"][0]["displayName"]["text"] == "Example Restaurant"
        assert result["data_attributions"][0]["provider"] == "Geoapify"


def test_linkedin_search_retains_only_company_pages(monkeypatch):
    monkeypatch.setattr(settings, "BRAVE_SEARCH_KEY", "test-token")

    def respond(request):
        assert request.url.params["country"] == "ALL"
        assert request.url.params["q"] == "site:linkedin.com/company hotel in Yangon"
        return httpx.Response(200, json={"query": {"more_results_available": True}, "web": {"results": [
            {"title": "Hotel A | LinkedIn", "url": "https://mm.linkedin.com/company/hotel-a"},
            {"title": "Hotel A again", "url": "https://www.linkedin.com/company/Hotel-A/"},
            {"title": "Person", "url": "https://www.linkedin.com/in/employee"},
            {"title": "Other", "url": "https://notlinkedin.com/company/other"},
        ]}})

    with httpx.Client(transport=httpx.MockTransport(respond)) as provider:
        result = linkedin_company_search(provider, "hotel in Yangon", 0)
    assert result == {"companies": [{"name": "Hotel A", "url": "https://www.linkedin.com/company/hotel-a/"}],
                      "nextPageToken": "1"}


def test_yangon_demo_campaigns_seed_once_and_export(client):
    seed()
    seed()
    demos = [item for item in client.get("/api/campaigns").json() if item.get("demo")]
    assert len(demos) == 2
    for demo in demos:
        assert demo["location"] == "Yangon" and demo["candidates"] == 100
        leads = client.get(f"/api/campaigns/{demo['id']}/leads").json()["leads"]
        assert len(leads) == 100 and all(lead["loc"] == ["Yangon"] for lead in leads)
        assert client.get(f"/api/campaigns/{demo['id']}/leads.xlsx").content.startswith(b"PK")
