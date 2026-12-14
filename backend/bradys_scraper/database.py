from contextlib import contextmanager
from uuid import uuid4

from sqlalchemy import JSON, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from .settings import DATABASE_URL


engine = create_engine(DATABASE_URL, pool_pre_ping=True)


if engine.dialect.name == "sqlite":
    @event.listens_for(engine, "connect")
    def sqlite_settings(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("PRAGMA busy_timeout=10000")


def new_id() -> str:
    return str(uuid4())


class Base(DeclarativeBase):
    pass


class WorkspaceSetting(Base):
    __tablename__ = "workspace_settings"
    name: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[str] = mapped_column(String(160))


class Profile(Base):
    __tablename__ = "business_profiles"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    data: Mapped[dict] = mapped_column(JSON)
    updated_at: Mapped[float] = mapped_column(Float)


class ICP(Base):
    __tablename__ = "icp_versions"
    __table_args__ = (UniqueConstraint("profile_id", "version"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    profile_id: Mapped[str] = mapped_column(ForeignKey("business_profiles.id"), index=True)
    version: Mapped[int] = mapped_column(Integer)
    profile_snapshot: Mapped[dict] = mapped_column(JSON)
    data: Mapped[dict] = mapped_column(JSON)
    approved_at: Mapped[float | None] = mapped_column(Float)
    created_at: Mapped[float] = mapped_column(Float)


class Campaign(Base):
    __tablename__ = "campaigns"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    icp_id: Mapped[str] = mapped_column(ForeignKey("icp_versions.id"))
    config: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[float] = mapped_column(Float, index=True)


class CustomSource(Base):
    __tablename__ = "custom_sources"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(160))
    url: Mapped[str] = mapped_column(String(2048), unique=True)
    listing_class: Mapped[str | None] = mapped_column(String(80))
    created_at: Mapped[float] = mapped_column(Float)


class Run(Base):
    __tablename__ = "campaign_runs"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    campaign_id: Mapped[str] = mapped_column(ForeignKey("campaigns.id"), unique=True)
    snapshot: Mapped[dict] = mapped_column(JSON)
    state: Mapped[str] = mapped_column(String(24), index=True)
    queued_at: Mapped[float] = mapped_column(Float)
    deadline: Mapped[float] = mapped_column(Float)
    finished_at: Mapped[float | None] = mapped_column(Float)
    stop_reason: Mapped[str | None] = mapped_column(String(80))
    command: Mapped[str | None] = mapped_column(String(24))
    lease: Mapped[str | None] = mapped_column(String(36))
    lease_until: Mapped[float | None] = mapped_column(Float)
    next_at: Mapped[float] = mapped_column(Float, index=True)
    iterations: Mapped[int] = mapped_column(Integer, default=0)
    checkpoint: Mapped[dict] = mapped_column(JSON)


class Company(Base):
    __tablename__ = "companies"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    namespace: Mapped[str] = mapped_column(String(16), index=True)
    name: Mapped[str] = mapped_column(String(220))
    normalized_name: Mapped[str] = mapped_column(String(220), index=True)
    domain: Mapped[str | None] = mapped_column(String(253), index=True)
    business_key: Mapped[str | None] = mapped_column(String(200), index=True)
    merged_into: Mapped[str | None] = mapped_column(ForeignKey("companies.id"))


class Establishment(Base):
    __tablename__ = "establishments"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id"), index=True)
    name: Mapped[str] = mapped_column(String(220))
    locality: Mapped[str] = mapped_column(String(180))


class SourceRecord(Base):
    __tablename__ = "source_records"
    __table_args__ = (UniqueConstraint("provider", "mode", "external_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    provider: Mapped[str] = mapped_column(String(40))
    mode: Mapped[str] = mapped_column(String(16))
    external_id: Mapped[str] = mapped_column(String(200))
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id"), index=True)
    establishment_id: Mapped[str | None] = mapped_column(ForeignKey("establishments.id"))
    source_url: Mapped[str | None] = mapped_column(Text)
    attribution: Mapped[str] = mapped_column(String(250))


class Evidence(Base):
    __tablename__ = "evidence"
    __table_args__ = (UniqueConstraint("record_id", "field", "value_hash"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    record_id: Mapped[str] = mapped_column(ForeignKey("source_records.id"), index=True)
    field: Mapped[str] = mapped_column(String(50))
    value: Mapped[str] = mapped_column(Text)
    value_hash: Mapped[str] = mapped_column(String(64))
    retrieved_at: Mapped[float] = mapped_column(Float)
    expires_at: Mapped[float | None] = mapped_column(Float)
    permissions: Mapped[dict] = mapped_column(JSON)


class Lead(Base):
    __tablename__ = "campaign_leads"
    __table_args__ = (UniqueConstraint("run_id", "company_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    run_id: Mapped[str] = mapped_column(ForeignKey("campaign_runs.id"), index=True)
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id"), index=True)
    record_ids: Mapped[list] = mapped_column(JSON)
    evidence_ids: Mapped[list] = mapped_column(JSON)
    reviewed_depth: Mapped[int] = mapped_column(Integer, default=0)
    research_depth: Mapped[int] = mapped_column(Integer, default=0)
    score: Mapped[float] = mapped_column(Float, default=0)
    coverage: Mapped[float] = mapped_column(Float, default=0)
    status: Mapped[str] = mapped_column(String(28), default="Insufficient Information")
    result: Mapped[dict] = mapped_column(JSON)
    merged_into: Mapped[str | None] = mapped_column(ForeignKey("campaign_leads.id"))


class Assessment(Base):
    __tablename__ = "assessments"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    lead_id: Mapped[str] = mapped_column(ForeignKey("campaign_leads.id"), index=True)
    assessed_at: Mapped[float] = mapped_column(Float)
    result: Mapped[dict] = mapped_column(JSON)


class Duplicate(Base):
    __tablename__ = "duplicate_reviews"
    __table_args__ = (UniqueConstraint("run_id", "left_id", "right_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    run_id: Mapped[str] = mapped_column(ForeignKey("campaign_runs.id"), index=True)
    left_id: Mapped[str] = mapped_column(ForeignKey("campaign_leads.id"))
    right_id: Mapped[str] = mapped_column(ForeignKey("campaign_leads.id"))
    reason: Mapped[str] = mapped_column(String(220))
    status: Mapped[str] = mapped_column(String(16), default="pending")
    resolved_at: Mapped[float | None] = mapped_column(Float)


class Feedback(Base):
    __tablename__ = "feedback"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    lead_id: Mapped[str] = mapped_column(ForeignKey("campaign_leads.id"), index=True)
    disposition: Mapped[str] = mapped_column(String(16))
    note: Mapped[str] = mapped_column(Text)
    created_at: Mapped[float] = mapped_column(Float)


class RunEvent(Base):
    __tablename__ = "run_events"
    __table_args__ = (Index("run_event_cursor", "run_id", "id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[str] = mapped_column(ForeignKey("campaign_runs.id"))
    kind: Mapped[str] = mapped_column(String(40))
    at: Mapped[float] = mapped_column(Float)
    data: Mapped[dict] = mapped_column(JSON)


class Usage(Base):
    __tablename__ = "usage_entries"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    run_id: Mapped[str | None] = mapped_column(ForeignKey("campaign_runs.id"), index=True)
    provider: Mapped[str] = mapped_column(String(80))
    operation: Mapped[str] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(16))
    reserved: Mapped[int] = mapped_column(Integer)
    charged: Mapped[int | None] = mapped_column(Integer)
    estimated: Mapped[int | None] = mapped_column(Integer)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    request_count: Mapped[int] = mapped_column(Integer, default=1)
    request_id: Mapped[str | None] = mapped_column(String(200))
    started_at: Mapped[float] = mapped_column(Float)
    ended_at: Mapped[float | None] = mapped_column(Float)
    rates: Mapped[dict] = mapped_column(JSON)


@contextmanager
def transaction():
    with Session(engine, expire_on_commit=False) as session:
        try:
            if engine.dialect.name == "sqlite":
                session.execute(text("BEGIN IMMEDIATE"))
            yield session
            session.commit()
        except BaseException:
            session.rollback()
            raise
