from dataclasses import asdict
from time import time

from fastapi import APIRouter, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from bradys_scraper import settings
from bradys_scraper.research.contracts import CustomSourceInput
from bradys_scraper.persistence.models import CustomSource
from bradys_scraper.persistence.database import transaction
from bradys_scraper.integrations.http import ToolError
from bradys_scraper.sources.registry import adapters, registered_sources
from bradys_scraper.sources.website import WebsiteSource, public_url

from .common import default_model


router = APIRouter()


registry = adapters()


@router.get("/api/sources")
def source_capabilities():
    with transaction() as session:
        sources = {**registry, **registered_sources(session)}
        model = default_model(session)
    return {"sources": [asdict(adapter.capabilities) for key, adapter in sources.items() if key != "fsa"],
            "openrouter_available": bool(settings.MODEL_KEY), "model": model,
            "places_preview_available": bool(settings.GOOGLE_APPROVED and settings.GOOGLE_KEY),
            "map_research_available": bool(settings.GEOAPIFY_KEY),
            "linkedin_preview_available": bool(settings.LINKEDIN_TOKEN)}


@router.post("/api/custom-sources", status_code=201)
def add_custom_source(body: CustomSourceInput):
    try:
        url = public_url(body.url)
        with transaction() as session:
            if session.scalar(select(CustomSource.id).where(CustomSource.url == url)):
                raise HTTPException(409, "This website is already a source.")
        if not WebsiteSource("check", body.name, url, body.listing_class).read(settings.PROVIDER_TIMEOUT):
            raise HTTPException(422, "No organization listings found. Use a page with JSON-LD or specify the CSS class on its listing links.")
        with transaction() as session:
            row = CustomSource(name=body.name, url=url, listing_class=body.listing_class, created_at=time())
            session.add(row)
            session.flush()
            return asdict(WebsiteSource(row.id, row.name, row.url, row.listing_class).capabilities)
    except ToolError as error:
        raise HTTPException(422, str(error)) from error
    except IntegrityError as error:
        raise HTTPException(409, "This website is already a source.") from error
