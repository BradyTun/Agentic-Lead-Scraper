import asyncio
import json
from time import time
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from bradys_scraper.persistence.models import Run, RunEvent
from bradys_scraper.persistence.database import transaction
from bradys_scraper.persistence.repository import TERMINAL

from .campaign_views import event_view


router = APIRouter()


TERMINAL_OR_REVIEW = {*TERMINAL, "Awaiting Review"}


def event_page(run_id, cursor):
    with transaction() as session:
        run = session.get(Run, run_id)
        rows = session.scalars(select(RunEvent).where(RunEvent.run_id == run_id, RunEvent.id > cursor)
                               .order_by(RunEvent.id).limit(100)).all()
        return [event_view(row) for row in rows], run.state in {*TERMINAL_OR_REVIEW, "Paused"}


@router.get("/api/runs/{run_id}/events")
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
