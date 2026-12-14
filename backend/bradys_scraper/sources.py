from dataclasses import dataclass, field
from concurrent.futures import Future
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from time import monotonic, sleep
from threading import Thread
from typing import Protocol
from urllib.parse import quote, urlsplit
import re

import httpx

from . import settings
from .contracts import SearchQuery
from .fixtures import CATALOG


class ToolError(Exception):
    def __init__(self, code: str, message: str, retry_after: float = 0):
        super().__init__(message)
        self.code = code
        self.retry_after = retry_after


def retry_seconds(value: str) -> float:
    try:
        return max(1, min(float(value), 300))
    except ValueError:
        try:
            remaining = (parsedate_to_datetime(value) - datetime.now(timezone.utc)).total_seconds()
            return max(1, min(remaining, 300))
        except (TypeError, ValueError):
            return 2


@dataclass(frozen=True)
class Capability:
    provider: str
    name: str
    mode: str
    categories: tuple[str, ...]
    detail_fields: tuple[str, ...]
    coverage: str


@dataclass(frozen=True)
class Fact:
    key: str
    value: str
    display: bool = True
    store: bool = True
    model: bool = True
    expires_at: float | None = None


@dataclass(frozen=True)
class Record:
    external_id: str
    name: str
    kind: str
    locality: str
    domain: str | None
    source_url: str | None
    attribution: str
    facts: tuple[Fact, ...] = field(default_factory=tuple)
    business_id: str | None = None


@dataclass(frozen=True)
class SearchPage:
    records: tuple[Record, ...]
    cursor: str | None


class SourceAdapter(Protocol):
    @property
    def capabilities(self) -> Capability: ...

    def search(self, query: SearchQuery, cursor: str | None, timeout: float) -> SearchPage: ...

    def retrieve(self, external_id: str, timeout: float) -> Record: ...


class FixtureSource:
    def __init__(self, provider: str, name: str, categories: tuple[str, ...], detail_fields: tuple[str, ...]):
        self.capabilities = Capability(provider, name, "fixture", categories, detail_fields, "Synthetic Manchester and nearby UK businesses")
        self.rows = [row for row in CATALOG if row[0] == provider]

    def normalize(self, row, detail=False):
        _, external_id, name, category, domain, locality, extra = row
        detail_fields = self.capabilities.detail_fields
        facts = [Fact("industry", category), Fact("geography", locality)]
        if detail:
            facts.extend(Fact(key, value) for key, value in extra.items() if key in detail_fields or key == "branches")
        return Record(external_id, name, "company" if self.capabilities.provider == "linkedin" else "establishment",
                      locality, domain, None, f"{self.capabilities.name} demo data", tuple(facts))

    def search(self, query, cursor, timeout):
        category = query.category.casefold()
        location = query.location.casefold()
        keyword = query.keyword.casefold()
        rows = [row for row in self.rows if category in row[3] and location in row[5].casefold()
                and (not keyword or keyword in f"{row[2]} {row[3]}".casefold())]
        offset = int(cursor or 0)
        return SearchPage(tuple(self.normalize(row) for row in rows[offset:offset + 3]),
                          str(offset + 3) if offset + 3 < len(rows) else None)

    def retrieve(self, external_id, timeout):
        for row in self.rows:
            if row[1] == external_id:
                return self.normalize(row, detail=True)
        raise ToolError("not_found", "The fixture record is unavailable.")


FSA_BASE = "https://api.ratings.food.gov.uk"
FSA_CATEGORIES = ("restaurant", "cafe", "takeaway", "pub", "hotel")
FSA_TYPES = {
    "restaurant": "restaurant/cafe/canteen",
    "cafe": "restaurant/cafe/canteen",
    "takeaway": "takeaway/sandwich shop",
    "pub": "pub/bar/nightclub",
    "hotel": "hotel/bed & breakfast/guest house",
}
COMMERCIAL_TERMS = {
    "restaurant", "restaurants", "cafe", "café", "cafes", "cafés", "kitchen", "kitchens", "grill", "coffee", "pizza",
    "pizzeria", "bistro", "bar", "pub", "takeaway", "dining", "bakery", "tea", "food", "foods", "noodle", "noodles",
    "sushi", "ramen", "canteen", "hotel", "curry", "burger", "burgers", "tavern", "inn", "ltd", "limited",
}
FSA_ATTRIBUTION = "Food Standards Agency · Open Government Licence v3.0"


def checked_json(call, timeout: float, service: str):
    if timeout <= 0:
        raise ToolError("deadline", "The request did not fit the remaining time.")
    try:
        window = min(settings.PROVIDER_TIMEOUT, timeout)
        response_future = Future()

        def transport():
            try:
                response_future.set_result(call(timeout=window))
            except Exception as error:
                response_future.set_exception(error)

        # A socket read timeout alone allows a slow response to exceed the action deadline.
        Thread(target=transport, name="bradys-scraper-provider-request", daemon=True).start()
        response = response_future.result(timeout=window)
    except (httpx.TimeoutException, TimeoutError) as exc:
        raise ToolError("timeout", f"{service} timed out.") from exc
    except httpx.RequestError as exc:
        raise ToolError("network", f"{service} could not be reached.") from exc
    if response.status_code == 429:
        retry = retry_seconds(response.headers.get("Retry-After", "2"))
        raise ToolError("rate_limit", f"{service} is rate limiting requests.", retry)
    if response.status_code >= 500:
        raise ToolError("unavailable", f"{service} is temporarily unavailable.", 2)
    if response.status_code >= 400:
        raise ToolError("rejected", f"{service} rejected the request.")
    try:
        data = response.json()
    except ValueError as exc:
        raise ToolError("invalid_response", f"{service} returned invalid JSON.") from exc
    if not isinstance(data, dict):
        raise ToolError("invalid_response", f"{service} returned an unexpected response.")
    return data


class FSASource:
    capabilities = Capability("fsa", "Food Standards Agency", "live", FSA_CATEGORIES, ("industry", "geography"),
                              "Registered food establishments in the United Kingdom")

    def __init__(self, client: httpx.Client | None = None):
        self.client = client or httpx.Client()
        self.lookup: dict[str, list] = {}
        self.last_request = 0.0
        self.request_count = 0

    def get(self, path, until, params=None):
        delay = max(0, self.last_request + settings.FSA_INTERVAL - monotonic())
        if delay >= until - monotonic():
            raise ToolError("deadline", "Source throttling would exceed the remaining time.")
        if delay:
            sleep(delay)
        self.last_request = monotonic()
        self.request_count += 1
        return checked_json(lambda **options: self.client.get(
            f"{FSA_BASE}/{path}", params=params, headers={"x-api-version": "2", "Accept": "application/json"}, **options),
            until - monotonic(), "Food Standards Agency")

    def resolve(self, path, collection, key, label, value, until):
        if collection not in self.lookup:
            rows = self.get(path, until).get(collection)
            if not isinstance(rows, list):
                raise ToolError("invalid_response", "The FSA lookup is unavailable.")
            self.lookup[collection] = rows
        for row in self.lookup[collection]:
            if str(row.get(label, "")).strip().casefold() == value.strip().casefold():
                return row[key]
        raise ToolError("unsupported_query", f"Food Standards Agency does not recognize {value[:80]} in this lookup.")

    def normalize(self, raw):
        name = " ".join(str(raw.get("BusinessName") or "").split())[:220]
        category = str(raw.get("BusinessType") or "")
        locality = str(raw.get("LocalAuthorityName") or "")[:180]
        external_id = str(raw.get("FHRSID") or "")
        clear_business = bool(COMMERCIAL_TERMS.intersection(word.strip(".,&()'ʼ-").casefold() for word in name.split()))
        postcode = str(raw.get("PostCode") or "")
        commercial_address = any(raw.get(f"AddressLine{index}") for index in (1, 2, 3, 4)) and postcode
        if (not name or not clear_business or not commercial_address or not external_id.isdecimal()
                or not locality or category.casefold() not in FSA_TYPES.values()):
            return None
        return Record(external_id, name, "establishment", locality, None,
                      f"https://ratings.food.gov.uk/business/{external_id}", FSA_ATTRIBUTION,
                      (Fact("industry", category), Fact("geography", locality)))

    def search(self, query, cursor, timeout):
        until = monotonic() + timeout
        category_name = FSA_TYPES.get(query.category.casefold())
        if category_name is None:
            raise ToolError("unsupported_query", "Choose a supported FSA food category.")
        authority = self.resolve("Authorities/basic", "authorities", "LocalAuthorityId", "Name", query.location, until)
        business_type = self.resolve("BusinessTypes/basic", "businessTypes", "BusinessTypeId", "BusinessTypeName", category_name, until)
        page = int(cursor or 1)
        params = {"localAuthorityId": authority, "businessTypeId": business_type, "pageNumber": page, "pageSize": 20}
        if query.keyword:
            params["name"] = query.keyword
        data = self.get("Establishments", until, params)
        rows = data.get("establishments")
        if not isinstance(rows, list):
            raise ToolError("invalid_response", "The FSA search response is missing its results.")
        records = tuple(record for row in rows if (record := self.normalize(row)) is not None)
        meta = data.get("meta") or {}
        next_page = str(page + 1) if page < int(meta.get("totalPages") or page) else None
        return SearchPage(records, next_page)

    def retrieve(self, external_id, timeout):
        if not external_id.isdecimal():
            raise ToolError("invalid_record", "The FSA establishment identifier is invalid.")
        record = self.normalize(self.get(f"Establishments/{external_id}", monotonic() + timeout))
        if record is None:
            raise ToolError("not_found", "The current record has no eligible establishment data.")
        return record


def adapters(include_fixtures=False):
    from .live_sources import GLEIF, OpenStreetMap
    from .open_directory import OpenDirectory

    items: list[SourceAdapter] = [FSASource(), OpenDirectory(), OpenStreetMap(), GLEIF()]
    if include_fixtures:
        items.extend([
        FixtureSource("google_maps", "Google Maps", ("restaurant", "cafe", "office", "fine dining"),
                      ("relevance", "size", "signal")),
        FixtureSource("linkedin", "LinkedIn", ("professional services", "logistics", "technology", "restaurant", "cafe"),
                      ("size", "relevance", "signal")),
        ])
    return {adapter.capabilities.provider: adapter for adapter in items}


def registered_sources(session, selected=None):
    from sqlalchemy import select
    from .database import CustomSource
    from .website_source import WebsiteSource

    query = select(CustomSource).order_by(CustomSource.created_at)
    if selected is not None:
        identifiers = [key[4:] for key in selected if key.startswith("web:")]
        if not identifiers:
            return {}
        query = query.where(CustomSource.id.in_(identifiers))
    return {f"web:{row.id}": WebsiteSource(row.id, row.name, row.url, row.listing_class) for row in session.scalars(query)}


PLACES_BASE = "https://places.googleapis.com/v1"
PLACES_FIELDS = ("id", "displayName", "primaryType", "formattedAddress", "businessStatus", "googleMapsUri", "attributions")


def places_preview(client, query=None, cursor=None, place_id=None):
    if not settings.GOOGLE_APPROVED or not settings.GOOGLE_KEY:
        raise ToolError("disabled", "Live Google Places preview is disabled.")
    if place_id:
        path, mask = f"places/{quote(place_id, safe='')}", ",".join(PLACES_FIELDS)
        method, body = "GET", None
    else:
        path, mask = "places:searchText", ",".join([*(f"places.{name}" for name in PLACES_FIELDS), "nextPageToken"])
        method, body = "POST", {"textQuery": query, "pageSize": 10}
        if cursor:
            body["pageToken"] = cursor
    headers = {"X-Goog-Api-Key": settings.GOOGLE_KEY, "X-Goog-FieldMask": mask}
    data = checked_json(lambda **options: client.request(method, f"{PLACES_BASE}/{path}", headers=headers,
                                                        json=body, **options), settings.PROVIDER_TIMEOUT, "Google Places")
    results = [data] if place_id else data.get("places", [])
    return {"places": [{key: item[key] for key in PLACES_FIELDS if key in item} for item in results],
            "nextPageToken": data.get("nextPageToken"), "attribution": "Google Maps",
            "estimated_usd": 0.017 if place_id else 0.032}


def linkedin_preview(client, vanity_name):
    if not settings.LINKEDIN_TOKEN:
        raise ToolError("disabled", "LinkedIn lookup needs an authorized server token.")
    headers = {"Authorization": f"Bearer {settings.LINKEDIN_TOKEN}",
               "Linkedin-Version": settings.LINKEDIN_VERSION, "X-Restli-Protocol-Version": "2.0.0"}
    data = checked_json(lambda **options: client.get(
        "https://api.linkedin.com/rest/organizations", params={"q": "vanityName", "vanityName": vanity_name},
        headers=headers, **options), settings.PROVIDER_TIMEOUT, "LinkedIn")
    return {"companies": [{"name": row.get("localizedName"), "vanity_name": row.get("vanityName") or vanity_name}
                          for row in data.get("elements", []) if isinstance(row, dict)]}


def linkedin_company_search(client, query, offset):
    if not settings.BRAVE_SEARCH_KEY:
        raise ToolError("disabled", "In-app LinkedIn search requires a server search key.")
    data = checked_json(lambda **options: client.get(
        "https://api.search.brave.com/res/v1/web/search",
        params={"q": f"site:linkedin.com/company {query}", "country": "ALL", "count": 20,
                "offset": offset, "text_decorations": "false", "result_filter": "web"},
        headers={"X-Subscription-Token": settings.BRAVE_SEARCH_KEY}, **options),
        settings.PROVIDER_TIMEOUT, "LinkedIn company search")
    companies = {}
    for row in (data.get("web") or {}).get("results", []):
        if not isinstance(row, dict) or not isinstance(row.get("url"), str):
            continue
        try:
            url = urlsplit(row["url"])
        except ValueError:
            continue
        match = re.fullmatch(r"/company/([A-Za-z0-9_-]{1,160})/?", url.path)
        if url.scheme != "https" or not url.hostname or not (url.hostname == "linkedin.com"
                or url.hostname.endswith(".linkedin.com")) or not match:
            continue
        slug = match.group(1)
        companies.setdefault(slug.casefold(), {
            "name": str(row.get("title") or slug).removesuffix(" | LinkedIn")[:220],
            "url": f"https://www.linkedin.com/company/{slug}/",
        })
    more = (data.get("query") or {}).get("more_results_available")
    return {"companies": list(companies.values()), "nextPageToken": str(offset + 1) if more and offset < 9 else None}
