from sqlalchemy import select

from bradys_scraper.sources.live_directories import GLEIF, OpenStreetMap
from bradys_scraper.sources.open_directory import OpenDirectory
from bradys_scraper.persistence.models import CustomSource
from bradys_scraper.sources.website import WebsiteSource
from bradys_scraper.sources.fsa import FSASource
from bradys_scraper.sources.contracts import SourceAdapter
from bradys_scraper.sources.fixture import FixtureSource

def adapters(include_fixtures=False):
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
    query = select(CustomSource).order_by(CustomSource.created_at)
    if selected is not None:
        identifiers = [key[4:] for key in selected if key.startswith("web:")]
        if not identifiers:
            return {}
        query = query.where(CustomSource.id.in_(identifiers))
    return {f"web:{row.id}": WebsiteSource(row.id, row.name, row.url, row.listing_class) for row in session.scalars(query)}
