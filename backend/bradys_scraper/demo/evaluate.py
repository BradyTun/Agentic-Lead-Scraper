"""Run labeled, isolated prospect research evaluations."""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic, time

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select

from bradys_scraper.persistence import database
from bradys_scraper import settings
from bradys_scraper.api import source_config
from bradys_scraper.api import app
from bradys_scraper.persistence.models import Base, Duplicate, Lead, Run, RunEvent, SourceRecord
from bradys_scraper.persistence.database import transaction
from bradys_scraper.persistence.repository import evidence_for, ranked_leads
from bradys_scraper.sources.registry import adapters
from bradys_scraper.research.worker import ResearchWorker


TRUTH = {
    "pos": {"mill-one", "mill-two", "mill-hq", "harbor", "birch", "mosaic", "quay-cafe"},
    "hr": {"atlas-peaks", "northline-route", "atlas", "northline-office", "cinder", "firfield", "orchard"},
}


def successful(response):
    response.raise_for_status()
    return response.json()


def run_case(client, scenario, strategy, mode="replay"):
    start = monotonic()
    sample = successful(client.post(f"/api/examples/{scenario}"))
    icp_id = sample["icp"]["id"]
    successful(client.post(f"/api/icps/{icp_id}/approve"))
    campaign = successful(client.post("/api/campaigns", json={
        "name": f"{scenario} · {strategy}", "icp_id": icp_id, "location": "Manchester",
        "mode": mode, "sources": ["google_maps", "linkedin"],
    }))
    path = f"/api/campaigns/{campaign['id']}"
    launched = successful(client.post(f"{path}/control", json={"action": "launch"}))
    run_id = launched["run_id"]
    if strategy == "fixed":
        with transaction() as session:
            row = session.get(Run, run_id)
            row.snapshot = {**row.snapshot, "strategy": "fixed"}
    worker = ResearchWorker(sources=source_config.registry)
    status = launched
    for _ in range(125):
        with transaction() as session:
            run = session.get(Run, run_id)
            run.next_at = time()
        worker.tick()
        status = successful(client.get(path))
        if status["state"] not in {"Planning", "Running"}:
            break

    with transaction() as session:
        ranked = session.scalars(ranked_leads(run_id)).all()
        top = [lead for lead in ranked if lead.status == "Qualified"][:10]
        qualifications = [
            (lead, set(session.scalars(select(SourceRecord.external_id).where(SourceRecord.id.in_(lead.record_ids)))))
            for lead in top
        ]
        hits = sum(bool(ids & TRUTH[scenario]) for _, ids in qualifications)
        evidence_criteria = []
        for lead in ranked:
            visible = {item["id"] for item in evidence_for(session, lead)}
            for row in lead.result.get("criteria", []):
                if row["status"] != "unknown":
                    refs = set(row["evidence_ids"])
                    evidence_criteria.append(bool(refs) and refs <= visible)
        events = session.scalars(select(RunEvent).where(RunEvent.run_id == run_id).order_by(RunEvent.id)).all()
        decisions = [item.data for item in events if item.kind == "decision"]
        sources = [item.get("source") for item in decisions if item["action"] == "search"]
        alerts = session.scalars(select(Duplicate).where(Duplicate.run_id == run_id)).all()
        expected_pairs = {frozenset(("mint", "mint-nq"))} if scenario == "pos" else set()
        flagged_pairs = set()
        for alert in alerts:
            left = session.get(Lead, alert.left_id)
            right = session.get(Lead, alert.right_id)
            same_source_ids = set(session.scalars(select(SourceRecord.external_id).where(
                SourceRecord.id.in_([*left.record_ids, *right.record_ids]))))
            flagged_pairs.add(frozenset(same_source_ids))
        broken_entity_links = sum(
            specification <= set().union(*(ids for _, ids in qualifications))
            and not any(specification <= ids for _, ids in qualifications)
            for specification in ([{"mill-one", "mill-two"}] if scenario == "pos" else [])
        )
    usage = status["usage"]
    # Fixture labels stand in for reviewer acceptance in this offline comparison.
    normalized_cost = usage["charged_usd"] / hits if hits and not usage["reserved_usd"] else None
    return {
        "scenario": scenario, "strategy": strategy, "mode": mode, "state": status["state"], "stop_reason": status["stop_reason"],
        "first_source": sources[0] if sources else None, "search_sources": sources,
        "qualified": status["qualified"], "precision_at_10": hits / len(top) if top else None,
        "evidence_reference_support": sum(evidence_criteria) / len(evidence_criteria) if evidence_criteria else None,
        "mean_coverage_percent": round(sum(lead.coverage for lead in top) / len(top), 1) if top else None,
        "duplicate_alerts": len(flagged_pairs), "false_duplicate_alerts": len(flagged_pairs - expected_pairs),
        "missed_duplicate_alerts": len(expected_pairs - flagged_pairs), "broken_entity_links": broken_entity_links,
        "detail_actions": sum(item["action"] == "retrieve" for item in decisions),
        "source_actions": usage["source_calls"], "model_calls": usage["model_calls"],
        "calls_per_qualified": round((usage["source_calls"] + usage["model_calls"]) / len(top), 2) if top else None,
        "tokens_per_qualified": round((usage["input_tokens"] + usage["output_tokens"]) / len(top), 2) if top else None,
        "elapsed_seconds": round(monotonic() - start, 2),
        "charged_usd": usage["charged_usd"], "cost_per_label_accepted_usd": normalized_cost,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", action="store_true", help="Also run paid OpenRouter evaluations against fixture sources.")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.model and not settings.MODEL_KEY:
        parser.error("--model needs OPENROUTER_API_KEY")
    with TemporaryDirectory(prefix="bradys-scraper-evaluation-") as folder:
        engine = create_engine(f"sqlite:///{Path(folder) / 'eval.sqlite'}")
        database.engine = engine
        Base.metadata.create_all(engine)
        source_config.registry = adapters(include_fixtures=True)
        with TestClient(app) as client:
            results = [run_case(client, scenario, strategy) for scenario in TRUTH for strategy in ("adaptive", "fixed")]
            if args.model:
                results += [run_case(client, scenario, "adaptive", "model_fixture") for scenario in TRUTH]
        engine.dispose()
    output = json.dumps({"results": results}, indent=2) + "\n"
    if args.output:
        args.output.write_text(output, encoding="utf-8")
    print(output, end="")


if __name__ == "__main__":
    main()
