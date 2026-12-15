from bradys_scraper.research.contracts import CRITERIA, WEIGHTS, ICPInput, ProfileInput


DEMO_CITY = "Yangon"


PROFILE_FIELDS = {
    "museum": {
        "name": "Venue Ticketing Studio",
        "description": "Ticket booking and visitor management software for museums.",
        "industry": "Visitor management software",
        "products": "Timed-entry booking and visitor reporting",
        "target_markets": DEMO_CITY,
        "preferred_customer_types": "Museums",
    },
    "pos": {
        "name": "TablePilot",
        "description": "Point-of-sale and QR ordering software for hospitality operators.",
        "industry": "Hospitality software",
        "products": "POS, table ordering, branch reporting",
        "value_proposition": "Manage orders and reporting across venues in one place.",
        "customer_characteristics": "Food-service businesses with dine-in or takeaway operations",
        "problems_solved": "Manual order routing and inconsistent reporting",
        "target_markets": DEMO_CITY,
        "preferred_customer_types": "Restaurants, cafés and multi-site hospitality",
        "excluded_industries": "Grocery stores, mobile food vans and schools",
    },
    "hr": {
        "name": "PeopleLedger",
        "description": "HR workflow software for midsize and enterprise employers.",
        "industry": "HR software",
        "products": "Onboarding, people analytics and compliance workflows",
        "value_proposition": "Controllable HR workflows across large organizations.",
        "customer_characteristics": "Employers with 100 or more employees",
        "problems_solved": "Inconsistent onboarding and fragmented reporting",
        "target_markets": DEMO_CITY,
        "preferred_customer_types": "Professional services, logistics and technology employers",
        "excluded_industries": "Hospitality and sole traders",
    },
}


CATALOG = [
    # Provider, source identifier, company, category, domain, locality, optional detail
    ("google_maps", "mill-one", "Mill & Ember Kitchen", "restaurant", "mill-ember.example", "Manchester", {"branches": "Three dining venues", "signal": "A third dining venue recently opened", "relevance": "Table service and takeaway"}),
    ("google_maps", "mill-two", "Mill & Ember Kitchen", "restaurant", "mill-ember.example", "Manchester", {"relevance": "Table service"}),
    ("google_maps", "mint", "Mint Yard Cafe", "cafe", "mint-yard.example", "Manchester", {"relevance": "Dine-in and online ordering", "size": "One venue"}),
    ("google_maps", "mint-nq", "Mintyard Cafe", "cafe", None, "Manchester", {"relevance": "Coffee and counter service"}),
    ("google_maps", "mosaic", "Mosaic Table Restaurant", "restaurant", "mosaic-table.example", "Manchester", {"relevance": "Reservations and table service", "size": "Two venues"}),
    ("google_maps", "harbor", "Harbor Alley Grill", "restaurant", "harbor-alley.example", "Manchester", {"relevance": "Dine-in and takeaway", "size": "One venue"}),
    ("google_maps", "birch", "Birch Loom Bistro", "restaurant", "birch-loom.example", "Manchester", {"relevance": "Dine-in service", "size": "One venue"}),
    ("google_maps", "atlas", "Atlas Peaks Consulting", "office", "atlas-peaks.example", "Manchester", {"relevance": "Professional services office"}),
    ("google_maps", "northline-office", "Northline Route Logistics", "office", "northline-route.example", "Manchester", {"relevance": "Regional distribution office"}),
    ("google_maps", "outer", "Larkspur Kitchen", "restaurant", "larkspur.example", "Leeds", {"relevance": "Table service"}),
    ("linkedin", "mill-hq", "Mill & Ember Kitchen Ltd", "restaurant", "mill-ember.example", "Manchester", {"size": "35 employees", "relevance": "Operates multiple dine-in venues"}),
    ("linkedin", "quay-cafe", "Quay Finch Cafe Group", "cafe", "quay-finch.example", "Manchester", {"relevance": "Counter and table service", "size": "45 employees", "signal": "Announced a new city location"}),
    ("linkedin", "atlas-peaks", "Atlas Peaks Consulting Ltd", "professional services", "atlas-peaks.example", "Manchester", {"size": "380 employees", "relevance": "Delivers consulting from multiple offices", "signal": "Recruiting a people operations lead"}),
    ("linkedin", "northline-route", "Northline Route Logistics Ltd", "logistics", "northline-route.example", "Manchester", {"size": "610 employees", "relevance": "Regional distribution employer", "signal": "Opening another distribution center"}),
    ("linkedin", "cinder", "Cinder Heath Technology", "technology", "cinder-heath.example", "Manchester", {"size": "220 employees", "relevance": "Software and managed services employer"}),
    ("linkedin", "firfield", "Firfield Research Systems", "technology", "firfield.example", "Manchester", {"size": "160 employees", "relevance": "Software development employer"}),
    ("linkedin", "orchard", "Orchard Vale Partners", "professional services", "orchard-vale.example", "Manchester", {"size": "115 employees", "relevance": "Professional services employer"}),
    ("linkedin", "kestrel", "Kestrel Moor Consulting", "professional services", "kestrel-moor.example", "Manchester", {"size": "14 employees", "relevance": "Single-site consultancy"}),
    ("linkedin", "baltic", "Baltic Ridge Logistics", "logistics", "baltic-ridge.example", "Liverpool", {"size": "420 employees", "relevance": "Distribution employer"}),
]


def demo_profile(scenario: str) -> ProfileInput:
    return ProfileInput.model_validate(PROFILE_FIELDS[scenario])


def propose_icp(profile: ProfileInput, scenario: str | None = None) -> ICPInput:
    text = f"{profile.description} {profile.products} {profile.preferred_customer_types}".lower()
    scenario = scenario or ("museum" if "museum" in text
                            else "pos" if any(word in text for word in ("restaurant", "ordering", "hospitality"))
                            else "hr" if any(word in text for word in ("onboarding", " hr ", "human resources"))
                            else "general")
    if scenario == "museum":
        categories, industries = ["museum"], ["Museums"]
        size, roles, signals = "Any size", ["Visitor services manager"], []
        sources = ["open_directory"]
    elif scenario == "pos":
        categories = ["fine dining", "restaurant", "cafe"] if profile.name == "TablePilot" else ["restaurant", "cafe"]
        industries = ["Hospitality", "Food service"]
        size = "Any size. Multi-site operators may benefit from shared reporting."
        roles = ["Owner", "Operations manager"]
        signals = ["New venue opening", "Expansion to multiple locations"]
        sources = ["google_maps", "linkedin", "open_directory"]
    elif scenario == "hr":
        categories = ["professional services", "logistics", "technology"]
        industries = ["Professional services", "Logistics", "Technology"]
        size = "100 or more employees"
        roles = ["Head of People", "HR operations director"]
        signals = ["Hiring for people operations", "Opening an additional office or facility"]
        sources = ["linkedin", "google_maps"]
    else:
        categories = [value.strip()[:160] for value in profile.preferred_customer_types.split(",") if value.strip()][:12]
        categories = categories or [profile.industry[:160] or "Business services"]
        industries = [profile.industry[:160]] if profile.industry else []
        size, roles, signals, sources = "Open", ["Owner", "Operations manager"], [], ["linkedin", "google_maps"]
    targets = [value.strip()[:160] for value in profile.target_markets.split(",") if value.strip()][:12]
    problems = [profile.problems_solved[:160]] if profile.problems_solved else []
    weights = {"industry": 45, "geography": 35, "relevance": 20, "size": 0, "problem": 0, "signal": 0} if scenario in {"pos", "museum"} else WEIGHTS
    labels = {"industry": "Industry alignment", "geography": "Geographic alignment", "relevance": "Product relevance",
              "size": "Company size", "problem": "Business problem", "signal": "Buying signal"}
    guidance = {"industry": "Matches one of the target business categories", "geography": "Operates in the campaign location",
                "relevance": "Observed operations align with the product", "size": size,
                "problem": "A relevant problem is documented", "signal": "A defined buying signal is observed"}
    exclusions = [value.strip()[:160] for value in profile.excluded_industries.split(",") if value.strip()][:12]
    return ICPInput(industries=industries, categories=categories, company_size=size, geography=targets,
                    problems=problems, buying_signals=signals, roles=roles,
                    criteria=[{"key": key, "label": labels[key], "description": guidance[key], "weight": weights[key],
                               "required": key in {"industry", "geography"} or scenario == "hr" and key == "size"} for key in CRITERIA],
                    disqualifiers=exclusions, keywords=categories, negative_keywords=exclusions,
                    preferred_sources=sources, assumptions=["Product fit is a hypothesis until an operator confirms the ICP.",
                                                           "A listed business does not establish buying intent."])
