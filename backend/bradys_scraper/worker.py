import os
import signal
from time import sleep, time

from sqlalchemy import func, or_, select

from . import settings
from .contracts import SearchQuery
from .database import Lead, Run, SourceRecord, Usage, new_id, transaction
from .geoapify import MapListings
from .model import OpenRouter, Receipt, usd_to_micro
from .observability import log_event, setup, tracer
from .repository import ACTIVE, active_leads, event, evidence_for, get_costs, ingest, update_score
from .sources import ToolError, adapters, registered_sources
from .strategy import make_context, planner_context, replay_action, validate_action


class Halt(Exception):
    """The current action must stop without failing the campaign."""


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


class ResearchWorker:
    def __init__(self, sources=None, model=None):
        self.built_in_sources = sources if sources is not None else adapters()
        self.sources = self.built_in_sources
        self.map_listings = MapListings()
        self.model = model if model is not None else OpenRouter()

    def claim(self):
        now = time()
        with transaction() as session:
            available = or_(Run.lease_until.is_(None), Run.lease_until <= now)
            expired = session.scalar(select(Run).where(Run.state.in_([*ACTIVE, "Paused"]),
                                     Run.deadline <= now, available).order_by(Run.deadline).with_for_update(skip_locked=True))
            if expired:
                self.recover_pending(session, expired)
                at_boundary(session, expired)
            run = session.scalar(select(Run).where(Run.state.in_(ACTIVE), Run.next_at <= now, available)
                                 .order_by(Run.next_at, Run.queued_at).with_for_update(skip_locked=True))
            if not run:
                return None
            self.recover_pending(session, run)
            if not at_boundary(session, run):
                return None
            run.lease, run.lease_until = new_id(), now + settings.WORK_LEASE_SECONDS
            if run.state == "Planning":
                run.state = "Running"
                event(session, run, "state", state="Running")
            return run.id, run.lease

    def recover_pending(self, session, run):
        pending = session.scalars(select(Usage).where(Usage.run_id == run.id, Usage.status == "pending")).all()
        for row in pending:
            row.status = "unknown"
            row.ended_at = time()
            event(session, run, "recovery", operation=row.operation, attempt_id=row.id)

    def begin_attempt(self, run_id, lease, provider, operation, reserved=0, rates=None, request_count=1):
        issued = None
        with transaction() as session:
            run = locked_run(session, run_id)
            if run.lease == lease and at_boundary(session, run):
                costs = get_costs(session, run_id)
                if costs["accounted_micro"] + reserved > usd_to_micro(run.snapshot["budget_usd"]):
                    finish(session, run, "Awaiting Review", "budget_limit")
                else:
                    row = Usage(run_id=run_id, provider=provider, operation=operation, status="pending",
                                reserved=reserved, started_at=time(), rates=rates or {}, request_count=request_count)
                    session.add(row)
                    session.flush()
                    issued = row.id, min(settings.PROVIDER_TIMEOUT, max(0, run.deadline - time()))
        if issued is None:
            raise Halt()
        return issued

    def finalize_attempt(self, run_id, lease, attempt_id, receipt=None, error=None, uncertain=False, commit=None, request_count=None):
        with transaction() as session:
            run = locked_run(session, run_id)
            row = session.get(Usage, attempt_id)
            settle_usage(row, receipt, error, uncertain)
            if request_count is not None:
                row.request_count = request_count
            event(session, run, "usage", operation=row.operation, provider=row.provider, attempt_id=row.id,
                  duration_ms=round(1000 * (row.ended_at - row.started_at)), input_tokens=row.input_tokens,
                  output_tokens=row.output_tokens, charged_usd=None if row.charged is None else row.charged / 1_000_000,
                  cost_state=row.status, request_count=row.request_count, error=error)
            if run.lease == lease and commit:
                commit(session, run)
            return run.lease == lease

    def model_call(self, run_id, lease, purpose, context, allowed=None, commit=None):
        with transaction() as session:
            config = session.get(Run, run_id).snapshot.get("model_config")
        request = self.model.request(purpose, context, allowed, config)
        attempt, timeout = self.begin_attempt(run_id, lease, "openrouter", purpose, request.reserved, request.rates)
        try:
            with tracer.start_as_current_span("bradys_scraper.model", attributes={"run.id": run_id, "attempt.id": attempt,
                                                 "model.operation": purpose, "model.name": request.rates["model"]},
                                              record_exception=False, set_status_on_exception=False):
                result = self.model.execute(request, timeout)
        except ToolError as exc:
            self.finalize_attempt(run_id, lease, attempt, error=exc.code,
                                  uncertain=exc.code in {"timeout", "unavailable", "network", "invalid_response"})
            raise
        def save(session, run):
            if commit:
                commit(session, run, result)
        if not self.finalize_attempt(run_id, lease, attempt, receipt=result.receipt, error=result.error, commit=save):
            raise Halt()
        return result

    def plan(self, run_id, lease, run, context, costs):
        checkpoint = run.checkpoint
        proposed = None
        fallback = None
        mode = run.snapshot["mode"]
        if mode != "replay" and settings.MODEL_KEY and run.snapshot.get("model") != "none":
            try:
                response = self.model_call(run_id, lease, "plan", planner_context(context, costs, run.snapshot))
                proposed = response.value
                fallback = response.error
            except ToolError as exc:
                fallback = exc.code
        if proposed and not validate_action(*proposed, context, checkpoint):
            proposed, fallback = None, "action_validation"
        if not proposed:
            proposed = replay_action(context, checkpoint, baseline=run.snapshot.get("strategy") == "fixed")
        name, arguments = proposed
        with transaction() as session:
            current = locked_run(session, run_id)
            if current.lease != lease or not at_boundary(session, current):
                return None
            if fallback:
                event(session, current, "model_fallback", operation="plan", reason=fallback)
            if name == "stop":
                cooldown = checkpoint.get("cooldown", {})
                retry = [timestamp for timestamp in cooldown.values() if time() < timestamp < current.deadline]
                if retry and not any(item["status"] == "Qualified" for item in context["candidates"]):
                    current.next_at = min(retry)
                    event(session, current, "retry_wait", reason="Waiting for an available source.")
                else:
                    self.stop(session, current, "sources_exhausted")
                return None
            current.checkpoint = {**current.checkpoint, "pending": {"name": name, "arguments": arguments}}
            details = {key: value for key, value in arguments.items() if key in {"source", "category", "keyword", "lead_id"}}
            if name == "page":
                details["source"] = checkpoint["searches"][arguments["search_id"]]["source"]
            event(session, current, "decision", action=name, iteration=current.iterations, reason=arguments["reason"], **details)
        return name, arguments

    def stop(self, session, run, reason):
        checkpoint = run.checkpoint
        successful = checkpoint.get("successful_sources", [])
        failed = set(checkpoint.get("failed_sources", {}))
        all_failed = failed >= set(run.snapshot["sources"]) and not successful
        if reason in {"sources_exhausted", "no_progress"} and all_failed:
            finish(session, run, "Failed", "all_sources_failed")
        else:
            finish(session, run, "Awaiting Review", reason)

    def committed(self, session, run, action, source, progress):
        checkpoint = {**run.checkpoint, "pending": None}
        checkpoint["no_progress"] = 0 if any(progress.values()) else checkpoint.get("no_progress", 0) + 1
        run.checkpoint = checkpoint
        run.next_at = time() + (0.28 if run.snapshot["mode"] == "replay" else 0)
        event(session, run, "action_result", action=action, source=source, **progress)
        log_event(run.id, action, source=source, **progress)

    def source_failed(self, session, run, action, arguments, source, error):
        checkpoint = dict(run.checkpoint)
        failed = dict(checkpoint.get("failed_sources", {}))
        failed[source] = failed.get(source, 0) + 1
        delay = error.retry_after or (1 if error.code in {"timeout", "network"} else 0)
        cooldown = dict(checkpoint.get("cooldown", {}))
        if delay:
            cooldown[source] = time() + delay if failed[source] == 1 else run.deadline
        elif error.code in {"invalid_response", "rejected"}:
            cooldown[source] = run.deadline
        searches = dict(checkpoint.get("searches", {}))
        if not delay and action == "search":
            search_id = new_id()
            searches[search_id] = {"id": search_id, "source": source, "category": arguments["category"],
                                   "keyword": arguments["keyword"], "cursor": None, "last_yield": 0}
        if action == "page" and (not delay or failed[source] > 1):
            prior = searches[arguments["search_id"]]
            searches[prior["id"]] = {**prior, "cursor": None}
        run.checkpoint = {**checkpoint, "failed_sources": failed, "cooldown": cooldown, "searches": searches}
        event(session, run, "source_error", source=source, code=error.code, message=str(error))
        self.committed(session, run, action, source, {"new_candidates": 0, "new_evidence": 0, "score_changes": 0})

    def source_action(self, run_id, lease, action, args, run):
        checkpoint = run.checkpoint
        existing_search = checkpoint.get("searches", {}).get(args.get("search_id"))
        provider = existing_search["source"] if existing_search else args["source"]
        adapter = self.sources[provider]
        if action == "retrieve":
            with transaction() as session:
                record = session.get(SourceRecord, args["record_id"])
                external_id = record.external_id
        else:
            query_params = existing_search or args
            query = SearchQuery(category=query_params["category"], location=run.snapshot["location"], keyword=query_params["keyword"])
        request_start = getattr(adapter, "request_count", 0)
        attempt, timeout = self.begin_attempt(run_id, lease, provider, action, request_count=0)
        try:
            with tracer.start_as_current_span("bradys_scraper.source", attributes={"run.id": run_id, "attempt.id": attempt,
                                                 "source.provider": provider, "source.operation": action},
                                              record_exception=False, set_status_on_exception=False):
                if action == "retrieve":
                    records, cursor = (adapter.retrieve(external_id, timeout),), None
                else:
                    page = adapter.search(query, existing_search["cursor"] if existing_search else None, timeout)
                    records, cursor = page.records, page.cursor
        except ToolError as exc:
            self.finalize_attempt(run_id, lease, attempt, receipt=Receipt(0, 0, None, None, None), error=exc.code,
                                  request_count=getattr(adapter, "request_count", 0) - request_start,
                                  commit=lambda session, current: self.source_failed(session, current, action, args, provider, exc))
            return

        def commit(session, current):
            lead = session.get(Lead, args["lead_id"]) if action == "retrieve" else None
            progress = ingest(session, current, adapter.capabilities, records, lead)
            updated = dict(current.checkpoint)
            updated["successful_sources"] = sorted({*updated.get("successful_sources", []), provider})
            cooldown = dict(updated.get("cooldown", {}))
            cooldown.pop(provider, None)
            updated["cooldown"] = cooldown
            if action == "retrieve":
                updated["retrieved"] = [*updated.get("retrieved", []), args["record_id"]]
            else:
                searches = dict(updated.get("searches", {}))
                search_id = existing_search["id"] if existing_search else new_id()
                previous_cursor = existing_search["cursor"] if existing_search else None
                searches[search_id] = {"id": search_id, "source": provider, "category": query.category,
                                       "keyword": query.keyword, "cursor": cursor if cursor != previous_cursor else None,
                                       "last_yield": progress["new_candidates"]}
                updated["searches"] = searches
            current.checkpoint = updated
            self.committed(session, current, action, provider, progress)

        self.finalize_attempt(run_id, lease, attempt, receipt=Receipt(0, 0, None, None, None), commit=commit,
                              request_count=getattr(adapter, "request_count", 0) - request_start)

    def assessment(self, run_id, lease, args, run):
        with transaction() as session:
            candidates = []
            for lead_id in args["lead_ids"]:
                lead = session.get(Lead, lead_id)
                evidence = evidence_for(session, lead, "model")[:14]
                candidates.append({"lead_id": lead_id, "evidence": [
                    {"id": item["id"], "field": item["field"], "value": item["value"][:250]} for item in evidence]})
        def commit(session, current, model_result=None):
            proposals = {item.lead_id: item for item in model_result.value.leads} if model_result and model_result.value else {}
            changes = 0
            for item in candidates:
                lead = session.get(Lead, item["lead_id"])
                changes += int(update_score(session, current, lead, proposals.get(lead.id), assessed=True))
            self.committed(session, current, "assess", "openrouter" if model_result else None,
                           {"new_candidates": 0, "new_evidence": 0, "score_changes": changes})
        try:
            if run.snapshot["mode"] != "replay" and settings.MODEL_KEY and run.snapshot.get("model") != "none":
                context = {"rubric": run.snapshot["icp"]["criteria"], "target": run.snapshot["location"],
                           "product": run.snapshot["profile"]["products"][:500], "candidates": candidates}
                self.model_call(run_id, lease, "assessment", context, commit=commit)
                return
        except ToolError as exc:
            with transaction() as session:
                current = locked_run(session, run_id)
                if current.lease == lease:
                    event(session, current, "model_fallback", operation="assessment", reason=exc.code)
        with transaction() as session:
            current = locked_run(session, run_id)
            if current.lease == lease and at_boundary(session, current):
                commit(session, current)

    def step(self, run_id, lease):
        with transaction() as session:
            run = locked_run(session, run_id)
            if run.lease != lease or not at_boundary(session, run):
                return
            self.sources = {**self.built_in_sources, **registered_sources(session, run.snapshot["sources"])}
            if run.snapshot.get("map_research"):
                self.sources["google_maps"] = self.map_listings
            if any(key not in self.sources for key in run.snapshot["sources"]):
                self.stop(session, run, "sources_exhausted")
                return
            pending = run.checkpoint.get("pending")
            qualified = session.scalar(select(func.count()).select_from(active_leads(run.id).where(
                Lead.status == "Qualified").subquery()))
            if qualified >= run.snapshot["target_count"]:
                self.stop(session, run, "target_met")
                return
            if not pending and run.iterations >= run.snapshot["max_iterations"]:
                self.stop(session, run, "iteration_limit")
                return
            if not pending and run.checkpoint.get("no_progress", 0) >= 3:
                self.stop(session, run, "no_progress")
                return
            if not pending:
                run.iterations += 1
                context = make_context(session, run, self.sources)
                costs = get_costs(session, run.id)
        if pending:
            action, arguments = pending["name"], pending["arguments"]
        else:
            decision = self.plan(run_id, lease, run, context, costs)
            if not decision:
                return
            action, arguments = decision
        if action == "assess":
            self.assessment(run_id, lease, arguments, run)
        else:
            self.source_action(run_id, lease, action, arguments, run)

    def tick(self):
        claimed = self.claim()
        if not claimed:
            return False
        run_id, lease = claimed
        try:
            self.step(run_id, lease)
        except Halt:
            pass
        except Exception as exc:
            log_event(run_id, "worker_error", error_type=type(exc).__name__)
            with transaction() as session:
                run = locked_run(session, run_id)
                if run.lease == lease:
                    self.recover_pending(session, run)
                    finish(session, run, "Failed", "worker_error")
            if os.getenv("BRADYS_SCRAPER_RAISE_WORKER_ERRORS") == "1":
                raise
        finally:
            with transaction() as session:
                run = locked_run(session, run_id)
                if run.lease == lease:
                    if at_boundary(session, run):
                        run.lease, run.lease_until = None, None
        return True


if __name__ == "__main__":
    setup()
    worker = ResearchWorker()
    running = True

    def shutdown(*_):
        global running
        running = False

    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)
    while running:
        try:
            if not worker.tick():
                sleep(0.25)
        except Exception as error:
            log_event("worker", "queue_error", error_type=type(error).__name__)
            sleep(1)
