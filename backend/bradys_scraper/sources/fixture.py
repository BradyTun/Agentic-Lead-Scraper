from bradys_scraper.demo.fixtures import CATALOG
from bradys_scraper.sources.contracts import Capability, Fact, Record, SearchPage
from bradys_scraper.integrations.http import ToolError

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
