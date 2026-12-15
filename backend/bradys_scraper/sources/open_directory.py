import re
from urllib.parse import quote, urlencode

import httpx

from bradys_scraper.sources.contracts import Capability, Fact, Record, SearchPage
from bradys_scraper.integrations.http import ToolError, checked_json

CITIES = {"paris": ("Q90", "Paris"), "london": ("Q84", "London"), "manchester": ("Q18125", "Manchester"),
          "new york": ("Q60", "New York"), "berlin": ("Q64", "Berlin"), "singapore": ("Q334", "Singapore"),
          "yangon": ("Q37995", "Yangon")}
CATEGORIES = {"museum": "Q33506", "restaurant": "Q11707", "hotel": "Q27686",
              "university": "Q3918", "company": "Q783794", "cafe": "Q30022"}
WIKIDATA_ENDPOINT = "https://query.wikidata.org/sparql"
USER_AGENT = "BradysScraper/1.0 (https://github.com/BradyTun/Agentic-Lead-Scraper)"
PAGE_SIZE = 12


def maps_link(name, locality, cid=""):
    if re.fullmatch(r"[0-9]{1,20}", cid):
        return f"https://www.google.com/maps?cid={cid}"
    return "https://www.google.com/maps/search/?" + urlencode({"api": 1, "query": f"{name}, {locality}"})


def linkedin_link(slug):
    return f"https://www.linkedin.com/company/{quote(slug)}" if re.fullmatch(r"[\w.'-]{1,120}", slug) else None


def build_query(city_id, category_id, offset):
    return f"""
SELECT ?item ?name ?maps ?linkedin WHERE {{
  {{
    SELECT DISTINCT ?item ?name WHERE {{
      {{ ?item wdt:P159/wdt:P131* wd:{city_id} }} UNION {{ ?item wdt:P131/wdt:P131* wd:{city_id} }}
      UNION {{ ?item wdt:P276/wdt:P131* wd:{city_id} }}
      ?item wdt:P31/wdt:P279* wd:{category_id} .
      ?item rdfs:label ?name . FILTER (LANG(?name) = "en")
      FILTER EXISTS {{ {{ ?item wdt:P3749 ?external }} UNION {{ ?item wdt:P4264 ?external }} }}
    }} ORDER BY ?item LIMIT {PAGE_SIZE} OFFSET {offset}
  }}
  OPTIONAL {{ ?item wdt:P3749 ?maps }}
  OPTIONAL {{ ?item wdt:P4264 ?linkedin }}
}}"""


class OpenDirectory:
    def __init__(self, client=None):
        self.capabilities = Capability("open_directory", "Public business directory", "live",
                                       tuple(CATEGORIES), (), "Public organization and establishment references")
        self.client = client or httpx.Client()
        self.request_count = 0

    def _record(self, item, name, city, category, cid, linkedin):
        maps_url = maps_link(name, city, cid)
        facts = [Fact("industry", category), Fact("geography", city),
                 Fact("maps_listing" if cid.isdecimal() else "maps_search", maps_url, model=False)]
        if url := linkedin_link(linkedin):
            facts.append(Fact("linkedin_page", url, model=False))
        return Record(item, name[:220], "company", city, None, f"https://www.wikidata.org/wiki/{item}",
                      "Wikidata (CC0, public query)", tuple(facts),
                      business_id=f"wikidata:{item}")

    def search(self, query, cursor, timeout):
        city = CITIES.get(query.location.split(",")[0].casefold().strip())
        if city is None:
            raise ToolError("unsupported_query", "Choose one of the supported directory cities.")
        category_id = CATEGORIES.get(query.category)
        if category_id is None:
            raise ToolError("unsupported_query", "Choose a supported directory category.")
        offset = int(cursor or "0")
        params = {"query": build_query(city[0], category_id, offset), "format": "json"}
        keyword = query.keyword.casefold()
        self.request_count += 1
        data = checked_json(lambda **options: self.client.get(WIKIDATA_ENDPOINT, params=params,
                                headers={"User-Agent": USER_AGENT, "Accept": "application/sparql-results+json"}, **options),
                                min(timeout, 7), "Wikidata")
        rows = data.get("results", {}).get("bindings", [])
        records = {}
        result_ids = set()
        for row in rows:
            item = row.get("item", {}).get("value", "").rsplit("/", 1)[-1]
            if not re.fullmatch(r"Q[0-9]+", item):
                continue
            result_ids.add(item)
            name = row.get("name", {}).get("value", "")
            if not name or keyword not in name.casefold():
                continue
            cid = row.get("maps", {}).get("value", "")
            linkedin = row.get("linkedin", {}).get("value", "")
            if not cid.isdecimal() and not linkedin_link(linkedin):
                continue
            records.setdefault(item, self._record(item, name, city[1], query.category, cid, linkedin))
        return SearchPage(tuple(records.values()), str(offset + PAGE_SIZE) if len(result_ids) == PAGE_SIZE else None)

    def retrieve(self, external_id, timeout):
        raise ToolError("unsupported_query", "Directory records already include their available public links.")
