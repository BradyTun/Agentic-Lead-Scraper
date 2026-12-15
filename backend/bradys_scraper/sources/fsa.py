from time import monotonic, sleep

import httpx

from bradys_scraper import settings
from bradys_scraper.sources.contracts import Capability, Fact, Record, SearchPage
from bradys_scraper.integrations.http import ToolError, checked_json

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
