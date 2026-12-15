import re
from urllib.parse import urlsplit

import httpx

from bradys_scraper.sources.contracts import Capability, Fact, Record, SearchPage
from bradys_scraper.integrations.http import ToolError, checked_json


def website_domain(value):
    if not isinstance(value, str):
        return None
    try:
        url = urlsplit(value)
        host = (url.hostname or "").removeprefix("www.")
    except ValueError:
        return None
    return host if url.scheme in {"http", "https"} and "." in host and len(host) <= 253 else None


class LiveDirectory:
    def __init__(self, client=None):
        self.client = client or httpx.Client()
        self.request_count = 0

    def get(self, url, params, timeout):
        self.request_count += 1
        return checked_json(lambda **options: self.client.get(url, params=params, **options),
                            timeout, self.capabilities.name)

    def retrieve(self, external_id, timeout):
        raise ToolError("unsupported_operation", "This source supplies evidence during search.")


OSM_CITIES = {
    "berlin": (52.45, 13.32, 52.56, 13.47),
    "london": (51.46, -0.20, 51.56, -0.04),
    "manchester": (53.43, -2.30, 53.53, -2.17),
    "new york": (40.69, -74.04, 40.81, -73.95),
    "paris": (48.81, 2.24, 48.91, 2.42),
    "singapore": (1.26, 103.77, 1.36, 103.91),
    "yangon": (16.74, 96.08, 16.96, 96.25),
}
OSM_TAGS = {
    "restaurant": ("amenity", "restaurant"), "cafe": ("amenity", "cafe"),
    "hotel": ("tourism", "hotel"), "bakery": ("shop", "bakery"),
    "pharmacy": ("amenity", "pharmacy"), "clinic": ("amenity", "clinic"),
    "gym": ("leisure", "fitness_centre"), "museum": ("tourism", "museum"),
    "supermarket": ("shop", "supermarket"), "hairdresser": ("shop", "hairdresser"),
}
OSM_NOTICE = "© OpenStreetMap contributors · https://www.openstreetmap.org/copyright (ODbL)"


class OpenStreetMap(LiveDirectory):
    capabilities = Capability("openstreetmap", "OpenStreetMap", "live", tuple(OSM_TAGS), (),
                              "Central areas of Berlin, London, Manchester, New York, Paris, Singapore and Yangon.")

    def search(self, query, cursor, timeout):
        city = query.location.split(",")[0].strip()
        box, tag = OSM_CITIES.get(city.casefold()), OSM_TAGS.get(query.category)
        if not box or not tag:
            raise ToolError("unsupported_query", "OpenStreetMap needs a supported city and business category.")
        bounds = ",".join(map(str, box))
        key, value = tag
        ql = f'[out:json][timeout:8];nwr["{key}"="{value}"]["name"]({bounds});out tags 60;'
        data = self.get("https://overpass-api.de/api/interpreter", {"data": ql}, timeout)
        if data.get("remark"):
            raise ToolError("unavailable", "OpenStreetMap could not finish this search.", 2)
        records = []
        for row in data.get("elements", []):
            tags = row.get("tags", {})
            name, kind, identifier = tags.get("name"), row.get("type"), row.get("id")
            if not name or kind not in {"node", "way", "relation"} or not isinstance(identifier, int):
                continue
            if query.keyword and query.keyword.casefold() not in name.casefold():
                continue
            locality = tags.get("addr:city") or city
            domain = website_domain(tags.get("website") or tags.get("contact:website"))
            wikidata = tags.get("wikidata", "")
            records.append(Record(f"{kind}/{identifier}", name[:220], "establishment", locality[:160], domain,
                                  f"https://www.openstreetmap.org/{kind}/{identifier}", OSM_NOTICE,
                                  (Fact("industry", query.category), Fact("geography", locality[:160])),
                                  f"wikidata:{wikidata}" if re.fullmatch(r"Q[1-9][0-9]*", wikidata) else None))
        return SearchPage(tuple(records), None)


class GLEIF(LiveDirectory):
    capabilities = Capability("gleif", "GLEIF", "live", ("company",), (),
                              "Global LEI registry. Includes legal names and registered cities. Industry coverage is limited.")

    def search(self, query, cursor, timeout):
        city = query.location.split(",")[0].strip()
        page = int(cursor or 1)
        params = {"filter[entity.addresses.city]": city, "page[number]": page, "page[size]": 20}
        if query.keyword:
            params["filter[entity.legalName]"] = query.keyword
        data = self.get("https://api.gleif.org/api/v1/lei-records", params, timeout)
        records = []
        for row in data.get("data", []):
            attributes = row.get("attributes") or {}
            entity = attributes.get("entity") or {}
            lei = row.get("id", "")
            name = (entity.get("legalName") or {}).get("name")
            if not name or not re.fullmatch(r"[A-Z0-9]{20}", lei) or entity.get("status") != "ACTIVE":
                continue
            cities = [(entity.get(field) or {}).get("city") for field in ("legalAddress", "headquartersAddress")]
            locality = next((value for value in cities if value and value.casefold() == city.casefold()), None)
            if locality:
                records.append(Record(lei, name[:220], "company", locality[:160], None,
                                      f"https://api.gleif.org/api/v1/lei-records/{lei}", "GLEIF LEI reference data",
                                      (Fact("geography", locality[:160]),), f"lei:{lei}"))
        next_page = str(page + 1) if page < 3 and (data.get("links") or {}).get("next") else None
        return SearchPage(tuple(records), next_page)
