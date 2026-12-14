import re
from collections import defaultdict


STATUS_ORDER = {"Qualified": 0, "Potentially Qualified": 1, "Needs Review": 2,
                "Early Match": 3, "Insufficient Information": 4, "Rejected": 5}
VALUES = {"supported": 1, "partial": 0.5, "mismatch": 0, "unknown": 0, "conflict": 0}
SIZE_RANGE = re.compile(r"(\d[\d,]*)\s*[-–—]\s*(\d[\d,]*)\s*(?:employees|people)", re.IGNORECASE)
SIZE_MINIMUM = re.compile(r"(?:\bat least\s+(\d[\d,]*)|\b(\d[\d,]*)\s*(?:or more|\+))", re.IGNORECASE)
SIZE_EXACT = re.compile(r"\b(\d[\d,]*)\s*(?:employees|people)", re.IGNORECASE)
CATEGORY_TERMS = {"restaurant": {"restaurant", "restaurants", "dining", "hospitality"},
                  "cafe": {"cafe", "cafes", "coffee", "hospitality"},
                  "takeaway": {"takeaway", "takeaways", "hospitality"},
                  "pub": {"pub", "pubs", "hospitality"}, "hotel": {"hotel", "hotels", "hospitality"}}


def words(value: str) -> set[str]:
    return set(re.findall(r"\w+", value.casefold().replace("é", "e")))


def group_evidence(evidence: list[dict]):
    fields: dict[str, list[dict]] = defaultdict(list)
    for item in evidence:
        fields[item["field"]].append(item)
    return fields


def size_bounds(text: str):
    def number(value):
        return int(value.replace(",", ""))

    if result := SIZE_RANGE.search(text):
        return number(result[1]), number(result[2])
    if result := SIZE_MINIMUM.search(text):
        return number(result[1] or result[2]), float("inf")
    if result := SIZE_EXACT.search(text):
        return number(result[1]), number(result[1])
    return None


def industry_matches(value: str, categories: list[str]) -> bool:
    observed = words(value)
    for category in categories:
        tokens = words(category)
        if tokens and (tokens <= observed or (len(tokens) == 1 and observed.intersection(CATEGORY_TERMS.get(next(iter(tokens)), set())))):
            return True
    return False


def location_matches(value: str, target: str) -> bool:
    observed = [part.strip() for part in value.casefold().split(",")]
    expected = [part.strip() for part in target.casefold().split(",")]
    # Live sources may supply only the city. Compare qualifiers when both locations include them.
    return all(actual and actual == required for actual, required in zip(observed, expected))


def deterministic_states(snapshot: dict, evidence: list[dict], replay: bool) -> dict:
    fields = group_evidence(evidence)
    states = {}
    for key in ("industry", "geography", "size"):
        source_facts = fields[key]
        if key == "industry":
            def match(value):
                # An office classification describes the physical site, not its employer's vertical.
                return None if value.casefold() == "office" else industry_matches(value, snapshot["icp"]["categories"])
        elif key == "geography":
            def match(value):
                return location_matches(value, snapshot["location"])
        else:
            target = size_bounds(snapshot["icp"]["company_size"])
            if target is None:
                continue

            def match(value):
                observed = size_bounds(value)
                if observed is None:
                    return None
                if target[0] <= observed[0] <= observed[1] <= target[1]:
                    return True
                if observed[1] < target[0] or observed[0] > target[1]:
                    return False
                return None
        yes, no = [], []
        for item in source_facts:
            decision = match(item["value"])
            if key == "industry" and item.get("provider") == "fsa" and not decision:
                # A coarse registered food category cannot rule out a narrower restaurant niche.
                decision = None
            if decision is not None:
                (yes if decision else no).append(item["id"])
        if yes or no:
            status = "conflict" if yes and no else "supported" if yes else "mismatch"
            states[key] = {"status": status, "evidence_ids": [*yes, *no][:8]}
    if replay:
        for key in ("relevance", "signal", "problem"):
            if fields[key]:
                states[key] = {"status": "supported", "evidence_ids": [item["id"] for item in fields[key][:8]]}
    return states


def score(snapshot: dict, evidence: list[dict], proposed=None, ambiguous=False,
          replay=False, previous: dict | None = None) -> dict:
    evidence_by_id = {item["id"]: item for item in evidence}
    allowed_basis = {
        "industry": {"industry"}, "geography": {"geography"}, "size": {"size", "branches"},
        "relevance": {"relevance", "industry", "branches"}, "problem": {"problem"}, "signal": {"signal"},
    }
    valid = {}
    proposed_criteria = proposed.criteria if proposed else None
    if proposed_criteria is None and previous:
        proposed_criteria = previous.get("criteria", [])
    for criterion in proposed_criteria or []:
        item = criterion if isinstance(criterion, dict) else criterion.model_dump()
        key = item["key"]
        refs = list(dict.fromkeys(item["evidence_ids"]))
        if refs and all(ref in evidence_by_id and evidence_by_id[ref]["field"] in allowed_basis[key] for ref in refs):
            valid[key] = {"status": item["status"], "evidence_ids": refs}
    states = {**valid, **deterministic_states(snapshot, evidence, replay)}
    disqualifiers = [words(item) for item in snapshot["icp"]["disqualifiers"]]
    excluded = [item["id"] for item in evidence if item["field"] == "industry"
                and any(term and term <= words(item["value"]) for term in disqualifiers)]
    criteria = []
    for criterion in snapshot["icp"]["criteria"]:
        key = criterion["key"]
        weight = snapshot["weights"].get(key, criterion["weight"])
        evaluated = states.get(key, {"status": "unknown", "evidence_ids": []})
        criteria.append({**criterion, **evaluated, "weight": weight, "score": 100 * VALUES[evaluated["status"]]
                         if evaluated["status"] not in {"unknown", "conflict"} else None})
    total = sum(item["weight"] for item in criteria)
    known = sum(item["weight"] for item in criteria if item["score"] is not None)
    points = sum(item["weight"] * (item["score"] or 0) for item in criteria)
    fit = round(points / known, 1) if known else 0
    coverage = round(100 * known / total, 1)
    maximum_score = (points + (total - known) * 100) / total
    conflict = [item["label"] for item in criteria if item["status"] == "conflict"]
    required_missing = any(item["required"] and item["status"] != "supported" for item in criteria)
    required_failed = any(item["required"] and item["status"] == "mismatch" for item in criteria)
    required_supported = any(item["required"] and item["status"] == "supported" for item in criteria)
    threshold = snapshot["minimum_score"]
    if excluded:
        status, message = "Rejected", "Source evidence matches an approved exclusion."
    elif conflict or ambiguous:
        status, message = "Needs Review", "Resolve conflicting evidence or a possible duplicate."
    elif required_failed:
        status, message = "Rejected", "Source evidence contradicts a mandatory criterion."
    elif coverage < 40 and required_supported and fit >= threshold:
        status, message = "Early Match", "Evidence supports a required criterion. More research is needed to assess fit."
    elif coverage < 40:
        status, message = "Insufficient Information", "Too little of the approved rubric has evidence."
    elif fit >= threshold and coverage >= 70 and not required_missing:
        status, message = "Qualified", "Available evidence meets the campaign's qualification rules."
    elif maximum_score >= threshold:
        status, message = "Potentially Qualified", "Additional evidence could change the decision."
    else:
        status, message = "Rejected", "Remaining evidence gaps cannot raise fit to the threshold."
    inference = None
    if proposed and proposed.inference and proposed.inference_evidence_ids and all(
        ref in evidence_by_id for ref in proposed.inference_evidence_ids
    ):
        # The model may suggest relevance, but the interface uses a fixed, qualified statement.
        references = list(dict.fromkeys(proposed.inference_evidence_ids))
        if any(evidence_by_id[ref]["field"] in {"industry", "relevance", "branches"} for ref in references):
            inference = {"text": "The observed operations may fit the product. Buying intent is unconfirmed.",
                         "evidence_ids": references}
    if inference is None and previous and previous.get("inference"):
        old = previous["inference"]
        if all(ref in evidence_by_id for ref in old["evidence_ids"]):
            inference = old
    if inference is None and status == "Qualified" and states.get("industry", {}).get("evidence_ids"):
        inference = {"text": "The observed business category may fit the product. Buying intent is unconfirmed.",
                     "evidence_ids": states["industry"]["evidence_ids"]}
    return {"score": fit, "coverage": coverage, "status": status, "explanation": message, "criteria": criteria,
            "missing": [item["label"] for item in criteria if item["status"] == "unknown"],
            "contradictions": conflict, "exclusions": excluded, "inference": inference,
            "confidence": "low" if conflict or ambiguous or coverage < 40 else "medium" if coverage < 80 else "high"}
