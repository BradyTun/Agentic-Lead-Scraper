from time import time

from sqlalchemy import select

from bradys_scraper.persistence.models import SourceRecord
from bradys_scraper.persistence.repository import evidence_for, ranked_leads


def source_order(snapshot):
    ranking = snapshot["icp"]["preferred_sources"]
    return sorted(snapshot["sources"], key=lambda item: ranking.index(item) if item in ranking else len(ranking))


def make_context(session, run, registry):
    snapshot, checkpoint = run.snapshot, run.checkpoint
    order = source_order(snapshot)
    cooldown = checkpoint.get("cooldown", {})
    sources = [{"id": provider, "categories": registry[provider].capabilities.categories,
                "detail_fields": registry[provider].capabilities.detail_fields,
                "temporarily_unavailable": cooldown.get(provider, 0) > time()}
               for provider in order]
    candidates = []
    for lead in session.scalars(ranked_leads(run.id).limit(100)):
        lead_records = session.scalars(select(SourceRecord).where(SourceRecord.id.in_(lead.record_ids))).all()
        unknown = [row["key"] for row in lead.result.get("criteria", [])
                   if row["status"] == "unknown" and (row["weight"] > 0 or row["key"] in {"signal", "problem"})]
        records = [{"id": record.id, "provider": record.provider} for record in lead_records
                   if record.provider in registry and cooldown.get(record.provider, 0) <= time()
                   and record.id not in checkpoint.get("retrieved", [])
                   and set(registry[record.provider].capabilities.detail_fields).intersection(unknown)]
        candidates.append({"id": lead.id, "score": lead.score, "coverage": lead.coverage, "status": lead.status,
                           "depth": lead.research_depth, "unassessed": lead.reviewed_depth < lead.research_depth,
                           "unknown": unknown, "eligible_details": records})
    return {
        "location": snapshot["location"], "objective": snapshot["profile"]["products"][:400] or snapshot["profile"]["description"][:400],
        "target": snapshot["target_count"], "threshold": snapshot["minimum_score"],
        "criteria": [{key: value for key, value in item.items() if key in {"key", "description", "required", "weight"}}
                     for item in snapshot["icp"]["criteria"]],
        "target_categories": snapshot["icp"]["categories"], "keywords": snapshot["icp"]["keywords"],
        "instructions": snapshot["instructions"][:500], "sources": sources,
        "recent_searches": list(checkpoint.get("searches", {}).values())[-8:],
        "candidates": candidates, "remaining_iterations": snapshot["max_iterations"] - run.iterations + 1,
    }


def planner_context(context, costs, snapshot):
    return {**context, "candidates": context["candidates"][:12],
            "remaining_usd": max(0, snapshot["budget_usd"] - costs["accounted_micro"] / 1_000_000)}


def canonical_category(requested, source):
    normalized = requested.casefold().replace("é", "e").strip()
    if normalized in source["categories"]:
        return normalized
    singular = normalized.removesuffix("s")
    if singular in source["categories"]:
        return singular
    for candidate in source["categories"]:
        if candidate in normalized:
            return candidate
    return None


def validate_action(action, arguments, context, checkpoint):
    sources = {source["id"]: source for source in context["sources"] if not source["temporarily_unavailable"]}
    candidates = {candidate["id"]: candidate for candidate in context["candidates"]}
    if action == "search":
        source = sources.get(arguments["source"])
        if not source or (category := canonical_category(arguments["category"], source)) is None:
            return False
        arguments["category"] = category
        return not any(item["source"] == source["id"] and item["category"] == category and
                       item["keyword"].casefold() == arguments["keyword"].casefold()
                       for item in checkpoint.get("searches", {}).values())
    if action == "page":
        search = checkpoint.get("searches", {}).get(arguments["search_id"])
        return bool(search and search["cursor"] and search["source"] in sources)
    if action == "retrieve":
        candidate = candidates.get(arguments["lead_id"])
        return bool(candidate and any(item["id"] == arguments["record_id"] and item["provider"] == arguments["source"]
                                      for item in candidate["eligible_details"]))
    if action == "assess":
        return bool(arguments["lead_ids"]) and len(set(arguments["lead_ids"])) == len(arguments["lead_ids"]) and all(
            item in candidates and candidates[item]["unassessed"] for item in arguments["lead_ids"])
    return action == "stop"


def replay_action(context, checkpoint, baseline=False):
    sources = [source for source in context["sources"] if not source["temporarily_unavailable"]]
    source_ids = {source["id"] for source in sources}
    previous = list(checkpoint.get("searches", {}).values())
    shortlist = [candidate for candidate in context["candidates"] if candidate["status"] not in {"Rejected", "Needs Review"}]
    assess = sorted([candidate for candidate in shortlist if candidate["unassessed"]], key=lambda item: -item["depth"])
    detail = [candidate for candidate in shortlist if candidate["eligible_details"] and candidate["coverage"] >= 35]
    attempted = {(item["source"], item["category"], item["keyword"].casefold()) for item in previous}
    usable_pages = [item for item in previous if item["cursor"] and item["source"] in source_ids]

    def next_search():
        choices = sorted(sources, key=lambda source: source["id"]) if baseline else sources
        used_sources = {item["source"] for item in previous}
        if len(previous) >= 2 and not baseline:
            choices = sorted(sources, key=lambda source: source["id"] in used_sources)
        for source in choices:
            categories = source["categories"] if baseline else [
                category for value in context["target_categories"] if (category := canonical_category(value, source))
            ]
            for category in dict.fromkeys(categories or source["categories"][:1]):
                if (source["id"], category, "") not in attempted:
                    reason = "Try another eligible category or source after the earlier results." if previous else (
                        "The source has location and category filters suited to this ICP." if source["id"] != "linkedin" else
                        "Company profiles can supply organization and headcount context for this ICP.")
                    return "search", {"source": source["id"], "category": category, "keyword": "", "reason": reason}
        return None

    search = next_search()
    if not previous and search:
        return search
    if usable_pages and not baseline and (len(previous) < 2 or not search):
        return "page", {"search_id": usable_pages[0]["id"], "reason": "The prior search has another page of candidates."}
    if assess and (len(assess) >= 3 or not search or assess[0]["depth"] > 1):
        return "assess", {"lead_ids": [item["id"] for item in assess[:5]],
                          "reason": "Assess the fit of candidates with fresh evidence together."}
    if detail and not baseline and (len(previous) >= 2 or not search):
        lead = detail[0]
        record = lead["eligible_details"][0]
        return "retrieve", {"source": record["provider"], "record_id": record["id"], "lead_id": lead["id"],
                            "reason": "Available details can resolve a qualification gap for this candidate."}
    if search:
        return search
    if assess:
        return "assess", {"lead_ids": [item["id"] for item in assess[:5]], "reason": "Assess outstanding evidence before stopping."}
    if usable_pages:
        return "page", {"search_id": usable_pages[0]["id"], "reason": "Continue an eligible search with remaining results."}
    return "stop", {"reason": "Available queries and details have been exhausted."}
