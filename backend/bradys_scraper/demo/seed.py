from itertools import product
from time import time

from bradys_scraper.research.contracts import CampaignInput
from bradys_scraper.persistence.models import Campaign, ICP, Profile, Run, WorkspaceSetting
from bradys_scraper.persistence.database import transaction
from bradys_scraper.demo.fixtures import DEMO_CITY, demo_profile, propose_icp
from bradys_scraper.persistence.repository import event, identity_lock, ingest
from bradys_scraper.sources.contracts import Capability, Fact, Record


CAPABILITY = Capability("demo", "Demo data", "fixture", (), (), "Sample campaign evidence")
ROOTS = ("Bahan", "Dagon", "Hlaing", "Inya", "Kamayut", "Lanmadaw", "Pazundaung", "Sanchaung", "Sule", "Tamwe")
RESTAURANTS = (
    "Bistro", "Coffee House", "Kitchen", "Dining Room", "Canteen", "Supper Club",
    "Market Grill", "Noodle Bar", "Pantry", "Eatery",
)
EMPLOYERS = (
    "Advisory", "Digital", "Distribution", "Consulting", "Software", "Warehousing",
    "Research", "Logistics", "Systems", "Operations",
)
CAMPAIGNS = {"pos": ("Yangon hospitality", RESTAURANTS), "hr": ("Yangon employers", EMPLOYERS)}
DEMO_CAMPAIGN_IDS = {
    "pos": "39cfadcf-a39d-5907-a5a4-5a808490f3b4",
    "hr": "9cc7d2aa-a399-59e5-89ec-8ca157937fe9",
}


def demo_records(scenario, labels):
    for index, (root, label) in enumerate(product(ROOTS, labels)):
        name = f"{root} {label}"
        if scenario == "pos":
            industry = {"Coffee House": "cafe", "Pantry": "grocery"}.get(label, "restaurant")
            extra = {"relevance": "Table service and takeaway ordering"} if index % 5 else {}
        else:
            industry = ("professional services", "technology", "logistics")[index % 3]
            extra = {"size": f"{55 + 12 * index} employees", "relevance": "Operates multiple offices and hires staff"}
            if index % 5 == 0:
                extra["signal"] = "Recruiting a people operations lead"
        facts = {"industry": industry, "geography": DEMO_CITY, **extra}
        yield Record(f"{scenario}-{index + 1}", name, "establishment" if scenario == "pos" else "company",
                     DEMO_CITY, None, None, "Demo data", tuple(Fact(key, value, model=False) for key, value in facts.items()),
                     business_id=f"demo:{scenario}:{index + 1}")


def seed():
    with transaction() as session:
        identity_lock(session)
        for scenario, (name, labels) in CAMPAIGNS.items():
            identifier = DEMO_CAMPAIGN_IDS[scenario]
            if session.get(Campaign, identifier) or session.get(WorkspaceSetting, f"skip_demo_{scenario}"):
                continue
            now = time()
            sample = demo_profile(scenario)
            rubric = propose_icp(sample, scenario).model_dump(mode="json")
            profile_data = sample.model_dump(mode="json")
            profile_data["name"] = f"{profile_data['name']} Demo"
            profile_data["website"] = None
            profile = Profile(data=profile_data, updated_at=now)
            session.add(profile)
            session.flush()
            icp = ICP(profile_id=profile.id, version=1, profile_snapshot=profile_data,
                      data=rubric, approved_at=now, created_at=now)
            session.add(icp)
            session.flush()
            config = CampaignInput(name=name, icp_id=icp.id, location=DEMO_CITY, target_count=100,
                                   budget_usd=0, sources=["demo"], mode="replay").model_dump(mode="json")
            config["demo"] = True
            campaign = Campaign(id=identifier, icp_id=icp.id, config=config, created_at=now)
            session.add(campaign)
            session.flush()
            run = Run(campaign_id=campaign.id, state="Completed", queued_at=now, deadline=now, finished_at=now,
                      next_at=now, stop_reason="demo_ready", checkpoint={},
                      snapshot={**config, "profile": profile_data, "icp": rubric, "icp_version": 1})
            session.add(run)
            session.flush()
            ingest(session, run, CAPABILITY, demo_records(scenario, labels))
            event(session, run, "state", state="Completed", reason="demo_ready")


if __name__ == "__main__":
    seed()
