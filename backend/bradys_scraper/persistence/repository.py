import hashlib
import re
import unicodedata
from difflib import SequenceMatcher
from time import time

from sqlalchemy import case, func, or_, select, text

from bradys_scraper.persistence.models import (
    Assessment,
    Company,
    Duplicate,
    Establishment,
    Evidence,
    Feedback,
    Lead,
    RunEvent,
    SourceRecord,
    Usage,
)
from bradys_scraper.research.qualification import STATUS_ORDER, score


ACTIVE = {"Planning", "Running"}
TERMINAL = {"Completed", "Failed", "Cancelled"}


def event(session, run, kind, **payload):
    session.add(RunEvent(run_id=run.id, at=time(), kind=kind, data=payload))


def get_costs(session, run_id: str):
    rows = session.scalars(select(Usage).where(Usage.run_id == run_id)).all()
    charged = sum(row.charged or 0 for row in rows)
    outstanding = sum(row.reserved for row in rows if row.status in {"pending", "unknown"})
    return {
        "model_calls": sum(row.operation in {"plan", "assessment"} for row in rows),
        "source_calls": sum(row.operation in {"search", "page", "retrieve"} for row in rows),
        "source_api_calls": sum(row.request_count for row in rows if row.operation in {"search", "page", "retrieve"}),
        "input_tokens": sum(row.input_tokens or 0 for row in rows),
        "output_tokens": sum(row.output_tokens or 0 for row in rows),
        "estimated_usd": sum(row.estimated or 0 for row in rows) / 1_000_000,
        "charged_usd": charged / 1_000_000,
        "reserved_usd": outstanding / 1_000_000,
        "accounted_micro": charged + outstanding,
    }


def active_leads(run_id: str):
    return select(Lead).where(Lead.run_id == run_id, Lead.merged_into.is_(None))


def ranked_leads(run_id: str):
    order = case(STATUS_ORDER, value=Lead.status, else_=len(STATUS_ORDER))
    return active_leads(run_id).join(Company, Lead.company_id == Company.id).order_by(
        order, Lead.score.desc(), Lead.coverage.desc(), Company.normalized_name, Lead.company_id)


def evidence_for(session, lead, field_use="display") -> list[dict]:
    if not lead.evidence_ids:
        return []
    query = select(Evidence, SourceRecord).join(SourceRecord).where(
        Evidence.id.in_(lead.evidence_ids), or_(Evidence.expires_at.is_(None), Evidence.expires_at > time()))
    return [{"id": evidence.id, "field": evidence.field, "value": evidence.value, "retrieved_at": evidence.retrieved_at,
             "provider": record.provider, "mode": record.mode, "source_url": record.source_url,
             "attribution": "Demo data" if record.mode == "fixture" else record.attribution, "record_id": record.id}
            for evidence, record in session.execute(query.order_by(Evidence.field, Evidence.id))
            if evidence.permissions.get(field_use, False)]


def possible_duplicate(session, lead):
    return bool(session.scalar(select(func.count()).select_from(Duplicate).where(
        Duplicate.run_id == lead.run_id, Duplicate.status == "pending",
        or_(Duplicate.left_id == lead.id, Duplicate.right_id == lead.id))))


def update_score(session, run, lead, proposed=None, assessed=False):
    result = score(run.snapshot, evidence_for(session, lead), proposed, possible_duplicate(session, lead),
                   replay=run.snapshot["mode"] == "replay", previous=lead.result)
    if assessed:
        lead.reviewed_depth = lead.research_depth
    if result != lead.result:
        old = lead.status
        lead.result = result
        lead.score, lead.coverage, lead.status = result["score"], result["coverage"], result["status"]
        session.add(Assessment(lead_id=lead.id, assessed_at=time(), result=result))
        if old != lead.status:
            event(session, run, "qualification", lead_id=lead.id, status=lead.status, previous=old, score=lead.score)
        return True
    return False


def normalize_name(value: str):
    value = unicodedata.normalize("NFKD", value.casefold()).encode("ascii", "ignore").decode()
    tokens = re.findall(r"[a-z0-9]+", value)
    while tokens and tokens[-1] in {"ltd", "limited", "inc", "llc", "plc", "corp"}:
        tokens.pop()
    return " ".join(tokens)


def identity_lock(session):
    if session.bind.dialect.name == "postgresql":
        session.execute(text("SELECT pg_advisory_xact_lock(484236229)"))


def match_company(session, record, namespace):
    name = normalize_name(record.name)
    company = None
    if record.business_id:
        company = session.scalar(select(Company).where(Company.namespace == namespace,
                                 Company.business_key == record.business_id)
                                 .order_by(Company.merged_into.is_not(None), Company.id).limit(1))
        while company and company.merged_into:
            company = session.get(Company, company.merged_into)
    if not company and record.domain:
        possibilities = session.scalars(select(Company).where(Company.namespace == namespace,
                                        Company.domain == record.domain, Company.normalized_name == name,
                                        Company.merged_into.is_(None))).all()
        possibilities = [item for item in possibilities
                         if not record.business_id or not item.business_key or item.business_key == record.business_id]
        if name and len(possibilities) == 1:
            company = possibilities[0]
    if not company:
        company = Company(namespace=namespace, name=record.name, normalized_name=name, domain=record.domain,
                          business_key=record.business_id)
        session.add(company)
        session.flush()
    if not company.business_key and record.business_id:
        company.business_key = record.business_id
    if not company.domain and record.domain:
        company.domain = record.domain
    return company


def add_suggestions(session, run, lead, record, name):
    affected = []
    if not name:
        return affected
    existing = session.scalars(active_leads(run.id).where(Lead.id != lead.id)).all()
    for other in existing:
        other_company = session.get(Company, other.company_id)
        other_name = other_company.normalized_name
        closeness = SequenceMatcher(None, name.replace(" ", ""), other_name.replace(" ", "")).ratio()
        same_location = bool(record.locality) and any(
            item["field"] == "geography" and item["value"].casefold() == record.locality.casefold()
            for item in evidence_for(session, other))
        same_domain = bool(record.domain and record.domain == other_company.domain)
        if closeness < 0.88 or not (same_location or same_domain):
            continue
        left, right = sorted([lead.id, other.id])
        prior = session.scalar(select(Duplicate).where(Duplicate.run_id == run.id, Duplicate.left_id == left,
                                                       Duplicate.right_id == right))
        if not prior:
            reason = ("Similar names share a website domain. Verify that the listings refer to the same company."
                      if same_domain else "Similar names in the same locality without a verified shared identifier.")
            session.add(Duplicate(run_id=run.id, left_id=left, right_id=right, reason=reason))
            event(session, run, "duplicate", lead_id=lead.id, related_lead_id=other.id)
            affected.append(other)
    return affected


def ingest(session, run, capability, records, preferred_lead=None):
    identity_lock(session)
    new_leads = 0
    new_evidence = 0
    score_changes = 0
    for record in records:
        namespace = "fixture" if capability.mode == "fixture" else "live"
        source = session.scalar(select(SourceRecord).where(SourceRecord.provider == capability.provider,
                               SourceRecord.mode == capability.mode, SourceRecord.external_id == record.external_id))
        if source:
            company = session.get(Company, source.company_id)
        else:
            if session.scalar(select(func.count()).select_from(active_leads(run.id).subquery())) >= 250:
                continue
            company = match_company(session, record, namespace)
            location_id = None
            if record.kind == "establishment":
                location = Establishment(company_id=company.id, name=record.name, locality=record.locality)
                session.add(location)
                session.flush()
                location_id = location.id
            source = SourceRecord(provider=capability.provider, mode=capability.mode,
                                  external_id=record.external_id, company_id=company.id,
                                  establishment_id=location_id, source_url=record.source_url,
                                  attribution=record.attribution)
            session.add(source)
            session.flush()
        while company.merged_into:
            company = session.get(Company, company.merged_into)
        lead = preferred_lead or session.scalar(active_leads(run.id).where(Lead.company_id == company.id))
        if not lead:
            aliases = select(Company.id).where(Company.merged_into == company.id)
            lead = session.scalar(active_leads(run.id).where(Lead.company_id.in_(aliases)).order_by(Lead.id).limit(1))
        created = lead is None
        if created:
            if session.scalar(select(func.count()).select_from(active_leads(run.id).subquery())) >= 250:
                continue
            lead = Lead(run_id=run.id, company_id=company.id, record_ids=[], evidence_ids=[], result={})
            session.add(lead)
            session.flush()
            new_leads += 1
        record_added = source.id not in lead.record_ids
        if record_added:
            lead.record_ids = [*lead.record_ids, source.id]
        ids = list(lead.evidence_ids)
        for fact in record.facts:
            if not fact.store or fact.expires_at is not None and fact.expires_at <= time():
                continue
            digest = hashlib.sha256(fact.value.encode()).hexdigest()
            row = session.scalar(select(Evidence).where(Evidence.record_id == source.id,
                                 Evidence.field == fact.key, Evidence.value_hash == digest))
            if not row:
                row = Evidence(record_id=source.id, field=fact.key, value=fact.value, value_hash=digest,
                               retrieved_at=time(), expires_at=fact.expires_at,
                               permissions={"display": fact.display, "model": fact.model, "store": fact.store})
                session.add(row)
                session.flush()
            if row.id not in ids:
                ids.append(row.id)
                new_evidence += 1
        if lead.evidence_ids != ids or record_added:
            lead.evidence_ids = ids
            lead.research_depth += 1
        affected = add_suggestions(session, run, lead, record, company.normalized_name) if created else []
        for candidate in [lead, *affected]:
            score_changes += int(update_score(session, run, candidate))
    return {"new_candidates": new_leads, "new_evidence": new_evidence, "score_changes": score_changes}


def resolve_duplicate(session, run, duplicate, decision):
    identity_lock(session)
    left, right = session.get(Lead, duplicate.left_id), session.get(Lead, duplicate.right_id)
    duplicate.resolved_at = time()
    duplicate.status = "merged" if decision == "merge" else "dismissed"
    if decision == "merge":
        winner, loser = sorted([left, right], key=lambda lead: (not bool(session.get(Company, lead.company_id).domain), lead.id))
        winner.record_ids = list(dict.fromkeys([*winner.record_ids, *loser.record_ids]))
        winner.evidence_ids = list(dict.fromkeys([*winner.evidence_ids, *loser.evidence_ids]))
        winner.research_depth = max(winner.research_depth, loser.research_depth) + 1
        loser.merged_into = winner.id
        for feedback in session.scalars(select(Feedback).where(Feedback.lead_id == loser.id)):
            feedback.lead_id = winner.id
        for assessment in session.scalars(select(Assessment).where(Assessment.lead_id == loser.id)):
            assessment.lead_id = winner.id
        winning_company, losing_company = session.get(Company, winner.company_id), session.get(Company, loser.company_id)
        if not winning_company.merged_into and not losing_company.merged_into:
            losing_company.merged_into = winning_company.id
            for record in session.scalars(select(SourceRecord).where(SourceRecord.company_id == losing_company.id)):
                record.company_id = winning_company.id
            for branch in session.scalars(select(Establishment).where(Establishment.company_id == losing_company.id)):
                branch.company_id = winning_company.id
        # Retain ambiguous relationships to other companies instead of silently resolving them.
        related = session.scalars(select(Duplicate).where(Duplicate.run_id == run.id, Duplicate.status == "pending",
                     or_(Duplicate.left_id == loser.id, Duplicate.right_id == loser.id))).all()
        for item in related:
            other_id = item.right_id if item.left_id == loser.id else item.left_id
            if other_id == winner.id:
                item.status, item.resolved_at = "merged", time()
                continue
            first, second = sorted((other_id, winner.id))
            existing = session.scalar(select(Duplicate).where(Duplicate.run_id == run.id,
                                      Duplicate.left_id == first, Duplicate.right_id == second))
            if existing:
                item.status, item.resolved_at = "superseded", time()
            else:
                item.left_id, item.right_id = first, second
        update_score(session, run, winner)
    else:
        for lead in (left, right):
            update_score(session, run, lead)
    event(session, run, "duplicate_review", duplicate_id=duplicate.id, decision=decision)


def lead_summary(session, lead, details=False):
    from bradys_scraper.research.export import can_export
    from bradys_scraper.sources.registry import registered_sources

    company = session.get(Company, lead.company_id)
    records = session.scalars(select(SourceRecord).where(SourceRecord.id.in_(lead.record_ids))
                              .order_by(SourceRecord.provider, SourceRecord.external_id)).all()
    feedback = session.scalar(select(Feedback).where(Feedback.lead_id == lead.id).order_by(Feedback.created_at.desc()))
    sources = sorted({record.provider for record in records})
    summary = {"id": lead.id, "company_id": company.id, "name": company.name, "domain": company.domain,
               "status": lead.status, "score": lead.score, "coverage": lead.coverage, "confidence": lead.result.get("confidence"),
               "loc": sorted({item["value"] for item in evidence_for(session, lead) if item["field"] == "geography"}),
               "categories": sorted({item["value"] for item in evidence_for(session, lead) if item["field"] == "industry"}),
               "sources": sources, "exportable": can_export(sources, "live" if company.namespace == "live" else "replay"),
               "source_names": {key: adapter.capabilities.name
                                for key, adapter in registered_sources(session, sources).items()},
               "branches": len({record.establishment_id for record in records if record.establishment_id}),
               "research_depth": lead.research_depth,
               "feedback": {"disposition": feedback.disposition, "note": feedback.note} if feedback else None}
    if details:
        summary["result"] = lead.result
        summary["evidence"] = evidence_for(session, lead)
        summary["records"] = [{"id": record.id, "provider": record.provider, "mode": record.mode,
                               "external_id": record.external_id, "source_url": record.source_url,
                               "attribution": record.attribution} for record in records]
        summary["history"] = [{"at": row.assessed_at, "status": row.result["status"], "score": row.result["score"],
                               "coverage": row.result["coverage"]} for row in session.scalars(
            select(Assessment).where(Assessment.lead_id == lead.id).order_by(Assessment.assessed_at))]
    return summary
