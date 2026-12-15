from time import time

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from bradys_scraper import settings
from bradys_scraper.research.contracts import CampaignInput, Control
from bradys_scraper.persistence.models import Campaign, ICP, Run
from bradys_scraper.persistence.database import transaction
from bradys_scraper.integrations.openrouter import CATALOG_FALLBACK, model_configuration
from bradys_scraper.persistence.repository import ACTIVE, event
from bradys_scraper.integrations.http import ToolError
from bradys_scraper.sources.registry import registered_sources
from bradys_scraper.research.lifecycle import at_boundary, locked_run

from . import source_config
from .common import default_model, load
from .campaign_views import campaign_run, campaign_view, research_sources


router = APIRouter()


def validate_campaign(session, body: CampaignInput, launching=False):
    icp = load(session, ICP, body.icp_id, "ICP version not found.")
    if not icp.approved_at:
        raise HTTPException(409, "Approve the ICP before creating a campaign.")
    modes = {"fixture"} if body.mode != "live" else {"live"}
    available = {**source_config.registry, **registered_sources(session, body.sources)}
    for key in body.sources:
        if key not in available or available[key].capabilities.mode not in modes:
            raise HTTPException(422, "A selected source is unavailable. Edit the draft and choose a currently available source.")
    if (body.mode == "model_fixture" or ("fsa" in body.sources and body.mode == "live")) and not settings.MODEL_KEY:
        raise HTTPException(409, "Set OPENROUTER_API_KEY on the server for a model-backed campaign.")
    if research_sources(body) and body.model not in {None, "none"}:
        if launching and not settings.MODEL_KEY:
            raise HTTPException(409, "Set OPENROUTER_API_KEY to use the selected model.")
        if settings.MODEL_KEY:
            try:
                model_configuration(body.model)
            except ToolError as error:
                raise HTTPException(422, str(error)) from error
        elif body.model != settings.MODEL and body.model not in CATALOG_FALLBACK:
            raise HTTPException(422, "Choose an OpenRouter model from the available catalog.")
    weights = {item["key"]: body.weights.get(item["key"], item["weight"]) for item in icp.data["criteria"]}
    if not sum(weights.values()) or any(weights[item["key"]] == 0 for item in icp.data["criteria"] if item["required"]):
        raise HTTPException(422, "Use positive total weights and a positive weight for every mandatory criterion.")
    return icp


@router.post("/api/campaigns", status_code=201)
def create_campaign(body: CampaignInput):
    with transaction() as session:
        validate_campaign(session, body)
        row = Campaign(icp_id=body.icp_id, config=body.model_dump(mode="json"), created_at=time())
        session.add(row)
        session.flush()
        return campaign_view(session, row)


@router.patch("/api/campaigns/{campaign_id}")
def edit_campaign(campaign_id: str, body: CampaignInput):
    with transaction() as session:
        row = session.scalar(select(Campaign).where(Campaign.id == campaign_id).with_for_update())
        if not row:
            raise HTTPException(404, "Campaign not found.")
        if campaign_run(session, row.id):
            raise HTTPException(409, "Only draft campaigns can be edited.")
        validate_campaign(session, body)
        row.icp_id, row.config = body.icp_id, body.model_dump(mode="json")
        return campaign_view(session, row)


@router.get("/api/campaigns")
def campaigns():
    with transaction() as session:
        return [campaign_view(session, row) for row in session.scalars(select(Campaign).order_by(Campaign.created_at.desc()).limit(100))]


@router.get("/api/campaigns/{campaign_id}")
def campaign_detail(campaign_id: str):
    with transaction() as session:
        return campaign_view(session, load(session, Campaign, campaign_id, "Campaign not found."), True)


@router.post("/api/campaigns/{campaign_id}/control")
def control(campaign_id: str, body: Control):
    with transaction() as session:
        campaign = session.scalar(select(Campaign).where(Campaign.id == campaign_id).with_for_update())
        if not campaign:
            raise HTTPException(404, "Campaign not found.")
        previous = campaign_run(session, campaign_id)
        now = time()
        if body.action == "launch":
            if previous:
                return campaign_view(session, campaign, True)
            config = CampaignInput.model_validate(campaign.config)
            icp = validate_campaign(session, config, launching=True)
            sources = research_sources(config)
            model_config = None
            if sources and settings.MODEL_KEY and config.mode != "replay":
                try:
                    model_config = model_configuration(config.model or default_model(session))
                except ToolError as error:
                    raise HTTPException(422, str(error)) from error
            snapshot = {**campaign.config, "profile": icp.profile_snapshot, "icp": icp.data, "icp_version": icp.version,
                        "sources": sources, "map_research": "google_maps" in sources and config.mode == "live",
                        "model_config": model_config}
            state = "Planning" if sources else "Awaiting Review"
            reason = None if sources else "platform_review"
            run = Run(campaign_id=campaign.id, snapshot=snapshot, state=state, queued_at=now,
                      deadline=now + config.duration_seconds, next_at=now, checkpoint={},
                      finished_at=None if sources else now, stop_reason=reason)
            session.add(run)
            session.flush()
            event(session, run, "state", state=state, mode=config.mode, reason=reason)
        else:
            if not previous:
                raise HTTPException(409, "Launch the campaign first.")
            run = locked_run(session, previous.id)
            leased = run.lease_until is not None and run.lease_until > now
            if body.action == "pause" and run.state in ACTIVE:
                run.command = "pause"
                if not leased:
                    at_boundary(session, run)
            elif body.action == "resume" and run.state == "Paused":
                run.state, run.next_at = "Running", now
                if at_boundary(session, run):
                    event(session, run, "state", state="Running", reason="resumed")
            elif body.action == "cancel" and run.state in {*ACTIVE, "Paused"}:
                run.command = "cancel"
                if not leased:
                    at_boundary(session, run)
            elif body.action == "complete" and run.state == "Awaiting Review":
                run.state = "Completed"
                event(session, run, "state", state="Completed")
            else:
                raise HTTPException(409, "This action is unavailable in the current campaign state.")
        session.flush()
        return campaign_view(session, campaign, True)
