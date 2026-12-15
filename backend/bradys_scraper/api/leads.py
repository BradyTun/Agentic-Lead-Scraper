from time import time
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import select

from bradys_scraper.research.contracts import DuplicateInput, FeedbackInput
from bradys_scraper.persistence.models import Campaign, Duplicate, Feedback, Lead
from bradys_scraper.persistence.database import transaction
from bradys_scraper.research.export import workbook
from bradys_scraper.persistence.repository import (
    ACTIVE,
    event,
    evidence_for,
    lead_summary,
    ranked_leads,
    resolve_duplicate,
)
from bradys_scraper.research.lifecycle import locked_run

from .common import load
from .campaign_views import campaign_run


router = APIRouter()


@router.get("/api/campaigns/{campaign_id}/leads")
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


@router.get("/api/leads/{lead_id}")
def lead_detail(lead_id: str):
    with transaction() as session:
        row = load(session, Lead, lead_id, "Lead not found.")
        while row.merged_into:
            row = session.get(Lead, row.merged_into)
        return lead_summary(session, row, True)


@router.get("/api/campaigns/{campaign_id}/leads.xlsx")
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


@router.post("/api/leads/{lead_id}/feedback")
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


@router.post("/api/duplicates/{duplicate_id}")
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
