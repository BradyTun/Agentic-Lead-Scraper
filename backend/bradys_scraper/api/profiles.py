from time import time

import httpx
from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select, text

from bradys_scraper import settings
from bradys_scraper.research.contracts import GenerateICP, ICPInput, ProfileInput
from bradys_scraper.persistence.models import ICP, Profile, Usage
from bradys_scraper.persistence.database import transaction
from bradys_scraper.demo.fixtures import demo_profile, propose_icp
from bradys_scraper.integrations.openrouter import OpenRouter, model_configuration, usd_to_micro
from bradys_scraper.integrations.http import ToolError
from bradys_scraper.research.lifecycle import settle_usage

from .common import default_model, load


router = APIRouter()


def profile_view(profile):
    return {"id": profile.id, **profile.data, "updated_at": profile.updated_at}


def icp_view(row):
    return {"id": row.id, "profile_id": row.profile_id, "version": row.version,
            "approved_at": row.approved_at, "created_at": row.created_at, "data": row.data,
            "profile_snapshot": row.profile_snapshot}


@router.get("/api/profiles")
def profiles():
    with transaction() as session:
        return [profile_view(row) for row in session.scalars(select(Profile).order_by(Profile.updated_at.desc()))]


@router.post("/api/profiles", status_code=201)
def create_profile(body: ProfileInput):
    with transaction() as session:
        row = Profile(data=body.model_dump(mode="json"), updated_at=time())
        session.add(row)
        session.flush()
        return profile_view(row)


@router.patch("/api/profiles/{profile_id}")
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


@router.post("/api/examples/{scenario}", status_code=201)
def example(scenario: str):
    if scenario not in {"pos", "hr", "museum"}:
        raise HTTPException(404, "Demo profile not found.")
    body = demo_profile(scenario)
    with transaction() as session:
        row = Profile(data=body.model_dump(mode="json"), updated_at=time())
        session.add(row)
        session.flush()
        return {"profile": profile_view(row), "icp": add_icp(session, row.id, row.data, propose_icp(body, scenario))}


@router.get("/api/icps")
def list_icps(profile_id: str | None = None, approved: bool = False):
    query = select(ICP).order_by(ICP.created_at.desc())
    if profile_id:
        query = query.where(ICP.profile_id == profile_id)
    if approved:
        query = query.where(ICP.approved_at.is_not(None))
    with transaction() as session:
        return [icp_view(row) for row in session.scalars(query)]


@router.post("/api/profiles/{profile_id}/icps", status_code=201)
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


@router.patch("/api/icps/{icp_id}")
def edit_icp(icp_id: str, body: ICPInput):
    with transaction() as session:
        row = session.scalar(select(ICP).where(ICP.id == icp_id).with_for_update())
        if not row:
            raise HTTPException(404, "ICP version not found.")
        if row.approved_at:
            raise HTTPException(409, "Approved ICP versions are immutable. Generate a new version to edit.")
        row.data = body.model_dump(mode="json")
        return icp_view(row)


@router.post("/api/icps/{icp_id}/approve")
def approve_icp(icp_id: str):
    with transaction() as session:
        row = session.scalar(select(ICP).where(ICP.id == icp_id).with_for_update())
        if not row:
            raise HTTPException(404, "ICP version not found.")
        row.approved_at = row.approved_at or time()
        return icp_view(row)
