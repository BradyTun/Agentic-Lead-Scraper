from typing import Annotated

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from pydantic import Field, model_validator

from bradys_scraper import settings
from bradys_scraper.research.contracts import PlatformSource, Strict
from bradys_scraper.persistence.models import Campaign
from bradys_scraper.persistence.database import transaction
from bradys_scraper.sources.geoapify import CURSOR_PREFIX, PAGE_LIMIT, PAGE_SIZE, place_preview
from bradys_scraper.integrations.http import ToolError
from bradys_scraper.sources.previews import linkedin_company_search, linkedin_preview, places_preview

from .common import load
from .campaign_views import campaign_run, platform_searches


router = APIRouter()


class PlacesPreview(Strict):
    query: Annotated[str, Field(min_length=1, max_length=160)] | None = None
    cursor: Annotated[str, Field(min_length=1, max_length=2048)] | None = None
    place_id: Annotated[str, Field(min_length=1, max_length=256, pattern=r"^[A-Za-z0-9_-]+$")] | None = None

    @model_validator(mode="after")
    def exactly_one(self):
        if bool(self.query) == bool(self.place_id) or self.cursor and not self.query:
            raise ValueError("Use a search query or one place ID.")
        return self


class CampaignPlatformSearch(Strict):
    search_index: int = Field(ge=0, lt=6)
    cursor: Annotated[str, Field(min_length=1, max_length=2048)] | None = None


def campaign_places(client, query, location, cursor):
    category = query.removesuffix(f" in {location}")
    if cursor and cursor.startswith(CURSOR_PREFIX):
        offset = cursor.removeprefix(CURSOR_PREFIX)
        allowed_offsets = {str(page * PAGE_SIZE) for page in range(1, PAGE_LIMIT)}
        if offset not in allowed_offsets:
            raise HTTPException(422, "Invalid place search page.")
        return place_preview(client, category, location, int(offset))
    try:
        return places_preview(client, query=query, cursor=cursor)
    except ToolError as error:
        if not settings.GEOAPIFY_KEY or error.code not in {
            "disabled", "network", "timeout", "unavailable", "rate_limit", "rejected", "invalid_response",
        }:
            raise
    return place_preview(client, category, location, 0)


@router.post("/api/campaigns/{campaign_id}/platforms/{provider}/results")
def campaign_platform_results(campaign_id: str, provider: PlatformSource, body: CampaignPlatformSearch):
    with transaction() as session:
        load(session, Campaign, campaign_id, "Campaign not found.")
        run = campaign_run(session, campaign_id)
        if not run or provider not in run.snapshot.get("platform_sources", []):
            raise HTTPException(404, "This platform is not selected for the launched campaign.")
        options = platform_searches(run.snapshot, run.snapshot["icp"])
        if body.search_index >= len(options):
            raise HTTPException(422, "This campaign search is unavailable.")
        query = options[body.search_index]
        location = run.snapshot["location"]
    try:
        with httpx.Client() as client:
            if provider == "google_maps":
                result = campaign_places(client, query, location, body.cursor)
            else:
                if body.cursor is not None and body.cursor not in {str(page) for page in range(1, 10)}:
                    raise HTTPException(422, "Invalid LinkedIn search page.")
                result = linkedin_company_search(client, query, int(body.cursor or 0))
    except ToolError as error:
        status = {"disabled": 403, "rate_limit": 429, "unsupported_query": 422}.get(error.code, 502)
        raise HTTPException(status, str(error)) from error
    return JSONResponse(result, headers={"Cache-Control": "no-store"})


@router.post("/api/places/preview")
def preview(body: PlacesPreview):
    try:
        with httpx.Client() as client:
            result = places_preview(client, body.query, body.cursor, body.place_id)
    except ToolError as error:
        status = 403 if error.code == "disabled" else 429 if error.code == "rate_limit" else 502
        raise HTTPException(status, str(error)) from error
    return JSONResponse(result, headers={"Cache-Control": "no-store"})


class LinkedInPreview(Strict):
    vanity_name: Annotated[str, Field(min_length=1, max_length=120, pattern=r"^[A-Za-z0-9-]+$")]


@router.post("/api/linkedin/preview")
def preview_linkedin(body: LinkedInPreview):
    try:
        with httpx.Client() as client:
            result = linkedin_preview(client, body.vanity_name)
    except ToolError as error:
        status = 403 if error.code == "disabled" else 429 if error.code == "rate_limit" else 502
        raise HTTPException(status, str(error)) from error
    return JSONResponse(result, headers={"Cache-Control": "no-store"})
