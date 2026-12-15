from time import monotonic
from urllib.parse import urlencode

import httpx

from bradys_scraper import settings
from bradys_scraper.research.qualification import words
from bradys_scraper.sources.live_directories import website_domain
from bradys_scraper.sources.contracts import Capability, Fact, Record, SearchPage
from bradys_scraper.integrations.http import ToolError, checked_json


BASE = "https://api.geoapify.com"
PAGE_SIZE = 10
PAGE_LIMIT = 10
CURSOR_PREFIX = "geoapify:"
CATEGORIES = (
    ({"cafe", "cafes", "coffee"}, "catering.cafe"),
    ({"bakery", "bakeries"}, "commercial.food_and_drink.bakery"),
    ({"restaurant", "restaurants", "dining"}, "catering.restaurant"),
    ({"hotel", "hotels"}, "accommodation.hotel"),
    ({"supermarket", "supermarkets"}, "commercial.supermarket"),
    ({"pharmacy", "pharmacies"}, "healthcare.pharmacy"),
    ({"museum", "museums"}, "entertainment.museum"),
    ({"hospitality"}, "accommodation,catering"),
    ({"food", "catering"}, "catering"),
)


class MapListings:
    capabilities = Capability("google_maps", "Google Maps", "live",
                              ("restaurant", "cafe", "bakery", "hotel", "supermarket", "pharmacy", "museum"),
                              (), "Search mapped establishments through the configured fallback.")

    def __init__(self, client=None):
        self.client = client or httpx.Client()
        self.request_count = 0

    def get(self, path, params, deadline):
        self.request_count += 1
        return checked_json(lambda **options: self.client.get(f"{BASE}/{path}", params=params,
                            headers={"x-api-key": settings.GEOAPIFY_KEY}, **options),
                            deadline - monotonic(), "Place search")

    def listings(self, category, location, offset, timeout, keyword=""):
        if not settings.GEOAPIFY_KEY:
            raise ToolError("disabled", "Place research requires a configured fallback connection.")
        terms = words(category)
        places_category = next((value for keywords, value in CATEGORIES if keywords & terms), None)
        if not places_category:
            raise ToolError("unsupported_query", "Choose a supported place category such as restaurant, cafe, hotel, or museum.")
        deadline = monotonic() + timeout
        geocoded = self.get("v1/geocode/search", {"text": location, "format": "json", "limit": 1}, deadline)
        locations = geocoded.get("results")
        if not isinstance(locations, list):
            raise ToolError("invalid_response", "Place geocoding returned an unexpected response.")
        boundary = locations[0] if locations and isinstance(locations[0], dict) else {}
        area = boundary.get("place_id")
        if not area:
            raise ToolError("unsupported_query", "Choose a specific campaign location for place search.")
        params = {"categories": places_category, "filter": f"place:{area}", "limit": PAGE_SIZE,
                  "offset": offset, "lang": "en"}
        if keyword:
            params["name"] = keyword
        features = self.get("v2/places", params, deadline).get("features")
        if not isinstance(features, list):
            raise ToolError("invalid_response", "Place search returned an unexpected response.")
        listings = {}
        for feature in features:
            props = feature.get("properties") if isinstance(feature, dict) else None
            if not isinstance(props, dict):
                continue
            identifier, name = props.get("place_id"), props.get("name")
            if isinstance(identifier, str) and identifier and isinstance(name, str) and name.strip():
                listings[identifier] = props
        next_offset = offset + PAGE_SIZE
        next_page = next_offset if len(features) == PAGE_SIZE and next_offset < PAGE_SIZE * PAGE_LIMIT else None
        return listings, next_page, boundary.get("formatted")

    def search(self, query, cursor, timeout):
        listings, next_offset, boundary_label = self.listings(
            query.category, query.location, int(cursor or 0), timeout, query.keyword)
        records = []
        for identifier, props in listings.items():
            locality = str(props.get("city") or query.location)[:160]
            # The place filter verifies that each listing falls inside this geocoded area.
            geography = boundary_label if isinstance(boundary_label, str) and boundary_label else locality
            lat, lon = props.get("lat"), props.get("lon")
            url = (f"https://www.openstreetmap.org/?mlat={lat}&mlon={lon}#map=18/{lat}/{lon}"
                   if isinstance(lat, (int, float)) and isinstance(lon, (int, float)) else "https://www.geoapify.com/places-api/")
            records.append(Record(identifier, props["name"].strip()[:220], "establishment", locality,
                                  website_domain(props.get("website")), url, "Geoapify · © OpenStreetMap contributors",
                                  (Fact("industry", query.category), Fact("geography", geography[:160]))))
        return SearchPage(tuple(records), str(next_offset) if next_offset is not None else None)

    def retrieve(self, external_id, timeout):
        raise ToolError("unsupported_operation", "Place evidence is collected during search.")


def place_preview(client, category, location, offset):
    listings, next_offset, _ = MapListings(client).listings(category, location, offset, settings.PROVIDER_TIMEOUT)
    places = []
    for identifier, props in listings.items():
        address = props.get("formatted") or location
        link_query = urlencode({"api": 1, "query": f"{props['name']}, {address}"})
        places.append({"id": identifier, "displayName": {"text": props["name"]}, "formattedAddress": address,
                       "googleMapsUri": f"https://www.google.com/maps/search/?{link_query}"})
    return {"places": places, "nextPageToken": f"{CURSOR_PREFIX}{next_offset}" if next_offset is not None else None,
            "estimated_usd": None,
            "attribution": "Geoapify and OpenStreetMap",
            "data_attributions": [
                {"provider": "Geoapify", "providerUri": "https://www.geoapify.com/"},
                {"provider": "© OpenStreetMap contributors", "providerUri": "https://www.openstreetmap.org/copyright"},
            ]}
