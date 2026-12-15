from urllib.parse import urlencode

from sqlalchemy import func, select

from bradys_scraper import settings
from bradys_scraper.persistence.models import ICP, Lead, Run, RunEvent
from bradys_scraper.persistence.repository import get_costs
from bradys_scraper.sources.registry import registered_sources


def campaign_run(session, campaign_id):
    return session.scalar(select(Run).where(Run.campaign_id == campaign_id))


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
