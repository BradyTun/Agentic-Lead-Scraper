from urllib.parse import quote, urlsplit
import re


from bradys_scraper import settings
from bradys_scraper.integrations.http import ToolError, checked_json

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
