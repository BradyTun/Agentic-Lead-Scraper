from time import time

from sqlalchemy import select

from bradys_scraper.persistence.models import Run
from bradys_scraper.persistence.repository import ACTIVE, event


def locked_run(session, run_id):
    return session.scalar(select(Run).where(Run.id == run_id).with_for_update())


def finish(session, run, state, reason):
    run.state, run.stop_reason, run.command = state, reason, None
    run.finished_at = time()
    run.lease, run.lease_until = None, None
    event(session, run, "state", state=state, reason=reason)


def at_boundary(session, run):
    if run.command == "cancel":
        finish(session, run, "Cancelled", "cancelled")
        return False
    if time() >= run.deadline:
        finish(session, run, "Awaiting Review", "time_limit")
        return False
    if run.command == "pause":
        run.state, run.command = "Paused", None
        run.lease, run.lease_until = None, None
        event(session, run, "state", state="Paused")
        return False
    return run.state in ACTIVE


def settle_usage(row, receipt, error, uncertain):
    row.status = "unknown" if uncertain or receipt is not None and receipt.cost is None else "settled"
    row.ended_at = time()
    if receipt:
        row.charged = receipt.cost
        row.estimated = receipt.estimate
        row.input_tokens, row.output_tokens = receipt.input_tokens, receipt.output_tokens
        row.request_id = receipt.request_id
        if row.reserved == 0 and receipt.cost is None:
            row.status = "settled"
    elif error and not uncertain:
        row.charged = 0
