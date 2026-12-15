from dataclasses import dataclass, field
from typing import Protocol


from bradys_scraper.research.contracts import SearchQuery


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
