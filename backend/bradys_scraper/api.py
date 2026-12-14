import asyncio
import json
from dataclasses import asdict
from time import time
from typing import Annotated
from urllib.parse import urlencode

import httpx
from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse
from pydantic import Field, model_validator
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool

from . import settings
from .contracts import (CampaignInput, Control, CustomSourceInput, DuplicateInput, FeedbackInput, GenerateICP,
                        ICPInput, PlatformSource, ProfileInput, Short, Strict)
from .database import (Campaign, CustomSource, Duplicate, Feedback, ICP, Lead, Profile, Run, RunEvent, Usage,
                       WorkspaceSetting, transaction)
from .export import can_export, workbook
from .fixtures import demo_profile, propose_icp
from .geoapify import CURSOR_PREFIX, PAGE_LIMIT, PAGE_SIZE, place_preview
from .model import CATALOG_FALLBACK, OpenRouter, model_catalog, model_configuration, usd_to_micro
from .observability import setup
from .repository import ACTIVE, TERMINAL, event, evidence_for, get_costs, lead_summary, ranked_leads, resolve_duplicate
from .sources import ToolError, adapters, linkedin_company_search, linkedin_preview, places_preview, registered_sources
from .website_source import WebsiteSource, public_url
from .worker import at_boundary, locked_run, settle_usage


setup()
app = FastAPI(title="Brady's Scraper", version="1.0.0", docs_url="/api/docs", openapi_url="/api/openapi.json")
registry = adapters()
TERMINAL_OR_REVIEW = {*TERMINAL, "Awaiting Review"}


@app.middleware("http")
async def protect_local_service(request: Request, call_next):
    if request.method not in {"GET", "HEAD", "OPTIONS"} and request.headers.get("sec-fetch-site") == "cross-site":
        return JSONResponse({"detail": "Cross-site writes are disabled."}, status_code=403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


def load(session, model, identifier, message):
    row = session.get(model, identifier)
    if not row:
        raise HTTPException(404, message)
    return row


def profile_view(profile):
    return {"id": profile.id, **profile.data, "updated_at": profile.updated_at}


def icp_view(row):
    return {"id": row.id, "profile_id": row.profile_id, "version": row.version,
            "approved_at": row.approved_at, "created_at": row.created_at, "data": row.data,
            "profile_snapshot": row.profile_snapshot}


def campaign_run(session, campaign_id):
    return session.scalar(select(Run).where(Run.campaign_id == campaign_id))


def default_model(session):
    choice = session.get(WorkspaceSetting, "default_model")
    return choice.value if choice else settings.MODEL


def platform_searches(config, icp):
    categories = icp["categories"] + icp["industries"]
    unique = {}
    for value in categories:
        if category := " ".join(value.split()):
            unique.setdefault(category.casefold(), category)
    location = config["location"]
    return [category if location.casefold() in {"worldwide", "global"} else f"{category} in {location}"
            for category in list(unique.values())[:6]]


def platform_views(config, icp):
    views = []
    for provider in config.get("platform_sources", []):
        maps = provider == "google_maps"
        options = [{"query": query, "url": (
            "https://www.google.com/maps/search/?" + urlencode({"api": 1, "query": query}) if maps
            else "https://www.linkedin.com/search/results/companies/?" + urlencode({"keywords": query})
        )} for query in platform_searches(config, icp)]
        maps_available = (settings.GOOGLE_APPROVED and settings.GOOGLE_KEY) or settings.GEOAPIFY_KEY
        views.append({"provider": provider, "searches": options,
                      "in_app": bool(maps_available if maps else settings.BRAVE_SEARCH_KEY)})
    return views


def research_sources(config):
    sources = list(config.sources)
    if "google_maps" in config.platform_sources and settings.GEOAPIFY_KEY:
        sources.append("google_maps")
    return sources


def campaign_view(session, campaign, include_activity=False):
    run = campaign_run(session, campaign.id)
    view = {"id": campaign.id, **campaign.config, "created_at": campaign.created_at,
            "state": "Draft", "run_id": None, "qualified": 0, "candidates": 0, "iterations": 0,
            "profile_name": session.get(ICP, campaign.icp_id).profile_snapshot["name"]}
    view["source_names"] = {key: adapter.capabilities.name
                            for key, adapter in registered_sources(session, campaign.config["sources"]).items()}
    if include_activity and run:
        view["platform_views"] = platform_views(run.snapshot, run.snapshot["icp"])
    if not run:
        return view
    view["research_sources"] = run.snapshot["sources"]
    count_rows = session.execute(select(Lead.status, func.count()).where(Lead.run_id == run.id, Lead.merged_into.is_(None))
                                 .group_by(Lead.status)).all()
    counts = dict(count_rows)
    view.update(state=run.state, run_id=run.id, qualified=counts.get("Qualified", 0), candidates=sum(counts.values()),
                iterations=run.iterations, queued_at=run.queued_at, deadline=run.deadline, finished_at=run.finished_at,
                stop_reason=run.stop_reason, command=run.command, status_counts=counts, usage=get_costs(session, run.id))
    view["run_model"] = (run.snapshot.get("model_config") or {}).get("model") if run.snapshot["mode"] != "replay" else None
    if include_activity:
        view["events"] = [event_view(item) for item in session.scalars(select(RunEvent).where(RunEvent.run_id == run.id)
                          .order_by(RunEvent.id.desc()).limit(90)).all()][::-1]
    return view


def event_view(item):
    return {"id": item.id, "kind": item.kind, "at": item.at, **item.data}


@app.get("/api/health")
def health():
    with transaction() as session:
        session.execute(text("SELECT 1"))
    return {"status": "ok"}


@app.get("/api/sources")
def source_capabilities():
    with transaction() as session:
        sources = {**registry, **registered_sources(session)}
        model = default_model(session)
    return {"sources": [asdict(adapter.capabilities) for key, adapter in sources.items() if key != "fsa"],
            "openrouter_available": bool(settings.MODEL_KEY), "model": model,
            "places_preview_available": bool(settings.GOOGLE_APPROVED and settings.GOOGLE_KEY),
            "map_research_available": bool(settings.GEOAPIFY_KEY),
            "linkedin_preview_available": bool(settings.LINKEDIN_TOKEN)}


def available_models():
    catalog = model_catalog() if settings.MODEL_KEY else CATALOG_FALLBACK
    return {**catalog, settings.MODEL: model_configuration()}


@app.get("/api/models")
def models():
    options = available_models()
    with transaction() as session:
        return {"default_model": default_model(session),
                "models": sorted(options.values(), key=lambda row: (float(row["output"]), float(row["input"]), row["model"]))}


class DefaultModel(Strict):
    model: Short


@app.put("/api/models/default")
def set_default_model(body: DefaultModel):
    if body.model not in available_models():
        raise HTTPException(422, "Choose a model from the available catalog.")
    with transaction() as session:
        session.execute(text(
            "INSERT INTO workspace_settings (name, value) VALUES ('default_model', :model) "
            "ON CONFLICT (name) DO UPDATE SET value = excluded.value"
        ), {"model": body.model})
    return {"default_model": body.model}


@app.post("/api/custom-sources", status_code=201)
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


@app.get("/api/profiles")
def profiles():
    with transaction() as session:
        return [profile_view(row) for row in session.scalars(select(Profile).order_by(Profile.updated_at.desc()))]


@app.post("/api/profiles", status_code=201)
def create_profile(body: ProfileInput):
    with transaction() as session:
        row = Profile(data=body.model_dump(mode="json"), updated_at=time())
        session.add(row)
        session.flush()
        return profile_view(row)


@app.patch("/api/profiles/{profile_id}")
def save_profile(profile_id: str, body: ProfileInput):
    with transaction() as session:
        row = load(session, Profile, profile_id, "Business profile not found.")
        row.data, row.updated_at = body.model_dump(mode="json"), time()
        return profile_view(row)


def add_icp(session, profile_id, profile_snapshot, data):
    session.scalar(select(Profile).where(Profile.id == profile_id).with_for_update())
    version = session.scalar(select(func.max(ICP.version)).where(ICP.profile_id == profile_id)) or 0
    row = ICP(profile_id=profile_id, profile_snapshot=profile_snapshot, version=version + 1,
              data=data.model_dump(mode="json"), created_at=time())
    session.add(row)
    session.flush()
    return icp_view(row)


@app.post("/api/examples/{scenario}", status_code=201)
def example(scenario: str):
    if scenario not in {"pos", "hr", "museum"}:
        raise HTTPException(404, "Demo profile not found.")
    body = demo_profile(scenario)
    with transaction() as session:
        row = Profile(data=body.model_dump(mode="json"), updated_at=time())
        session.add(row)
        session.flush()
        return {"profile": profile_view(row), "icp": add_icp(session, row.id, row.data, propose_icp(body, scenario))}


@app.get("/api/icps")
def list_icps(profile_id: str | None = None, approved: bool = False):
    query = select(ICP).order_by(ICP.created_at.desc())
    if profile_id:
        query = query.where(ICP.profile_id == profile_id)
    if approved:
        query = query.where(ICP.approved_at.is_not(None))
    with transaction() as session:
        return [icp_view(row) for row in session.scalars(query)]


@app.post("/api/profiles/{profile_id}/icps", status_code=201)
def generate_icp(profile_id: str, body: GenerateICP):
    with transaction() as session:
        profile = load(session, Profile, profile_id, "Business profile not found.")
        snapshot = dict(profile.data)
        selection = body.model or default_model(session)
    if body.assisted:
        with httpx.Client() as client:
            model = OpenRouter(client)
            try:
                config = model_configuration(selection)
                if config is None:
                    raise ToolError("unsupported_model", "Choose an OpenRouter model for assisted drafting.")
                request = model.request("icp", snapshot, model_config=config)
            except ToolError as error:
                raise HTTPException(503, str(error)) from error
            with transaction() as session:
                # Count standalone profile generation independently from any later campaign.
                if session.bind.dialect.name == "postgresql":
                    session.execute(text("SELECT pg_advisory_xact_lock(484236230)"))
                day_start = time() // 86_400 * 86_400
                usage = session.scalars(select(Usage).where(Usage.run_id.is_(None), Usage.started_at >= day_start)).all()
                already = sum(row.reserved if row.status in {"pending", "unknown"} else row.charged or 0 for row in usage)
                if already + request.reserved > usd_to_micro("0.25"):
                    raise HTTPException(429, "Daily ICP generation budget reached.")
                attempt = Usage(provider="openrouter", operation="icp", status="pending", reserved=request.reserved,
                                started_at=time(), rates=request.rates)
                session.add(attempt)
                session.flush()
            error_code = None
            result = None
            try:
                result = model.execute(request, settings.PROVIDER_TIMEOUT)
            except ToolError as error:
                error_code = error.code
            with transaction() as session:
                usage_entry = session.get(Usage, attempt.id)
                settle_usage(usage_entry, result.receipt if result else None, result.error if result else error_code,
                             error_code in {"timeout", "unavailable", "network", "invalid_response"})
            if result is None or result.value is None:
                raise HTTPException(502, "OpenRouter could not return a valid ICP. Try again or generate a local draft.")
            icp = result.value
    else:
        icp = propose_icp(ProfileInput.model_validate(snapshot), body.scenario)
    with transaction() as session:
        return add_icp(session, profile_id, snapshot, icp)


@app.patch("/api/icps/{icp_id}")
def edit_icp(icp_id: str, body: ICPInput):
    with transaction() as session:
        row = session.scalar(select(ICP).where(ICP.id == icp_id).with_for_update())
        if not row:
            raise HTTPException(404, "ICP version not found.")
        if row.approved_at:
            raise HTTPException(409, "Approved ICP versions are immutable. Generate a new version to edit.")
        row.data = body.model_dump(mode="json")
        return icp_view(row)


@app.post("/api/icps/{icp_id}/approve")
def approve_icp(icp_id: str):
    with transaction() as session:
        row = session.scalar(select(ICP).where(ICP.id == icp_id).with_for_update())
        if not row:
            raise HTTPException(404, "ICP version not found.")
        row.approved_at = row.approved_at or time()
        return icp_view(row)


def validate_campaign(session, body: CampaignInput, launching=False):
    icp = load(session, ICP, body.icp_id, "ICP version not found.")
    if not icp.approved_at:
        raise HTTPException(409, "Approve the ICP before creating a campaign.")
    modes = {"fixture"} if body.mode != "live" else {"live"}
    available = {**registry, **registered_sources(session, body.sources)}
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


@app.post("/api/campaigns", status_code=201)
def create_campaign(body: CampaignInput):
    with transaction() as session:
        validate_campaign(session, body)
        row = Campaign(icp_id=body.icp_id, config=body.model_dump(mode="json"), created_at=time())
        session.add(row)
        session.flush()
        return campaign_view(session, row)


@app.patch("/api/campaigns/{campaign_id}")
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


@app.get("/api/campaigns")
def campaigns():
    with transaction() as session:
        return [campaign_view(session, row) for row in session.scalars(select(Campaign).order_by(Campaign.created_at.desc()).limit(100))]


@app.get("/api/campaigns/{campaign_id}")
def campaign_detail(campaign_id: str):
    with transaction() as session:
        return campaign_view(session, load(session, Campaign, campaign_id, "Campaign not found."), True)


@app.post("/api/campaigns/{campaign_id}/control")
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


@app.get("/api/campaigns/{campaign_id}/leads")
def leads(campaign_id: str):
    with transaction() as session:
        load(session, Campaign, campaign_id, "Campaign not found.")
        run = campaign_run(session, campaign_id)
        if not run:
            return {"leads": [], "duplicates": []}
        items = [lead_summary(session, lead) for lead in session.scalars(ranked_leads(run.id))]
        duplicates = [{"id": row.id, "left_id": row.left_id, "right_id": row.right_id, "reason": row.reason}
                      for row in session.scalars(select(Duplicate).where(Duplicate.run_id == run.id, Duplicate.status == "pending"))]
        return {"leads": items, "duplicates": duplicates}


@app.get("/api/leads/{lead_id}")
def lead_detail(lead_id: str):
    with transaction() as session:
        row = load(session, Lead, lead_id, "Lead not found.")
        while row.merged_into:
            row = session.get(Lead, row.merged_into)
        return lead_summary(session, row, True)


@app.get("/api/campaigns/{campaign_id}/leads.xlsx")
def excel_leads(campaign_id: str, status: Annotated[str, Query(max_length=32)] = "",
                query: Annotated[str, Query(max_length=160)] = ""):
    with transaction() as session:
        load(session, Campaign, campaign_id, "Campaign not found.")
        run = campaign_run(session, campaign_id)
        rows = []
        if run:
            for lead in session.scalars(ranked_leads(run.id)):
                if status and lead.status != status:
                    continue
                row = lead_summary(session, lead)
                if not row["exportable"]:
                    continue
                if query and query.casefold() not in " ".join([row["name"], *row["categories"], *row["loc"]]).casefold():
                    continue
                if "open_directory" in row["sources"]:
                    row["directory_links"] = {fact["field"]: fact["value"] for fact in evidence_for(session, lead)
                                              if fact["provider"] == "open_directory"}
                rows.append(row)
        payload = workbook(rows, run.snapshot["mode"] if run else "replay")
    return Response(payload, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="ranked-leads-{campaign_id[:8]}.xlsx"',
                             "Cache-Control": "no-store"})


@app.post("/api/leads/{lead_id}/feedback")
def feedback(lead_id: str, body: FeedbackInput):
    with transaction() as session:
        row = load(session, Lead, lead_id, "Lead not found.")
        run = locked_run(session, row.run_id)
        while row.merged_into:
            row = session.get(Lead, row.merged_into)
        session.add(Feedback(lead_id=row.id, disposition=body.disposition, note=body.note, created_at=time()))
        event(session, run, "feedback", lead_id=row.id, disposition=body.disposition)
        session.flush()
        return lead_summary(session, row)


@app.post("/api/duplicates/{duplicate_id}")
def duplicate_review(duplicate_id: str, body: DuplicateInput):
    with transaction() as session:
        row = load(session, Duplicate, duplicate_id, "Duplicate review not found.")
        run = locked_run(session, row.run_id)
        session.refresh(row)
        if row.status != "pending":
            raise HTTPException(409, "This match has already been reviewed.")
        if run.state in ACTIVE:
            raise HTTPException(409, "Pause the campaign or wait for review before resolving duplicates.")
        resolve_duplicate(session, run, row, body.decision)
        return {"status": row.status}


def event_page(run_id, cursor):
    with transaction() as session:
        run = session.get(Run, run_id)
        rows = session.scalars(select(RunEvent).where(RunEvent.run_id == run_id, RunEvent.id > cursor)
                               .order_by(RunEvent.id).limit(100)).all()
        return [event_view(row) for row in rows], run.state in {*TERMINAL_OR_REVIEW, "Paused"}


@app.get("/api/runs/{run_id}/events")
async def stream_events(run_id: str, request: Request, last_id: Annotated[str | None, Header(alias="Last-Event-ID")] = None,
                        after: Annotated[int, Query(ge=0)] = 0):
    def exists():
        with transaction() as session:
            return session.get(Run, run_id) is not None
    if not await run_in_threadpool(exists):
        raise HTTPException(404, "Run not found.")
    cursor = max(after, int(last_id)) if last_id and last_id.isdecimal() and len(last_id) < 16 else after

    async def listen():
        current = cursor
        heartbeat = time()
        while not await request.is_disconnected():
            items, resting = await run_in_threadpool(event_page, run_id, current)
            for item in items:
                current = item["id"]
                yield f"id: {current}\ndata: {json.dumps(item, separators=(',', ':'))}\n\n"
            if resting and len(items) < 100:
                yield "event: settled\ndata: {}\n\n"
                break
            if time() - heartbeat > 12:
                yield ": keepalive\n\n"
                heartbeat = time()
            await asyncio.sleep(0.35)
    return StreamingResponse(listen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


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


@app.post("/api/campaigns/{campaign_id}/platforms/{provider}/results")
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


@app.post("/api/places/preview")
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


@app.post("/api/linkedin/preview")
def preview_linkedin(body: LinkedInPreview):
    try:
        with httpx.Client() as client:
            result = linkedin_preview(client, body.vanity_name)
    except ToolError as error:
        status = 403 if error.code == "disabled" else 429 if error.code == "rate_limit" else 502
        raise HTTPException(status, str(error)) from error
    return JSONResponse(result, headers={"Cache-Control": "no-store"})
