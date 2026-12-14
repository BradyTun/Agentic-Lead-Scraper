from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator, model_validator


Short = Annotated[str, Field(min_length=1, max_length=160)]
Notes = Annotated[str, Field(max_length=1800)]
Source = str
PlatformSource = Literal["google_maps", "linkedin"]
Mode = Literal["replay", "model_fixture", "live"]
ReviewChoice = Literal["accepted", "rejected", "undecided"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ProfileInput(Strict):
    name: Short
    website: HttpUrl | None = None
    description: Annotated[str, Field(min_length=1, max_length=1800)]
    industry: Notes = ""
    products: Notes = ""
    pricing: Notes = ""
    value_proposition: Notes = ""
    customer_characteristics: Notes = ""
    problems_solved: Notes = ""
    target_markets: Notes = ""
    preferred_customer_types: Notes = ""
    excluded_industries: Notes = ""
    sales_context: Notes = ""

    @field_validator("website", mode="before")
    @classmethod
    def empty_website(cls, value):
        return None if value == "" else value


CriterionKey = Literal["industry", "geography", "relevance", "size", "problem", "signal"]
CRITERIA = ("industry", "geography", "relevance", "size", "problem", "signal")
WEIGHTS = {"industry": 30, "geography": 25, "relevance": 20, "size": 10, "problem": 8, "signal": 7}


class Criterion(Strict):
    key: CriterionKey
    label: Short
    description: Short
    weight: int = Field(ge=0, le=100)
    required: bool


class ICPInput(Strict):
    industries: list[Short] = Field(max_length=12)
    categories: list[Short] = Field(min_length=1, max_length=12)
    company_size: Short
    geography: list[Short] = Field(max_length=12)
    problems: list[Short] = Field(max_length=12)
    buying_signals: list[Short] = Field(max_length=12)
    roles: list[Short] = Field(max_length=12)
    criteria: list[Criterion] = Field(min_length=1, max_length=6)
    disqualifiers: list[Short] = Field(max_length=12)
    keywords: list[Short] = Field(max_length=12)
    negative_keywords: list[Short] = Field(max_length=12)
    preferred_sources: list[Short] = Field(max_length=6)
    assumptions: list[Short] = Field(max_length=12)

    @model_validator(mode="after")
    def valid_criteria(self):
        if len({criterion.key for criterion in self.criteria}) != len(self.criteria):
            raise ValueError("Qualification criteria must use unique keys.")
        if sum(criterion.weight for criterion in self.criteria) == 0:
            raise ValueError("At least one criterion must have positive weight.")
        if any(criterion.required and criterion.weight == 0 for criterion in self.criteria):
            raise ValueError("Required criteria must have positive weight.")
        return self


class GenerateICP(Strict):
    assisted: bool = False
    scenario: Literal["pos", "hr"] | None = None
    model: Short | None = None


class CampaignInput(Strict):
    name: Short
    icp_id: Short
    location: Short
    target_count: int = Field(default=10, ge=1, le=100)
    minimum_score: int = Field(default=70, ge=0, le=100)
    budget_usd: float = Field(default=1, ge=0, le=25, allow_inf_nan=False)
    duration_seconds: int = Field(default=300, ge=15, le=1800)
    max_iterations: int = Field(default=30, ge=1, le=100)
    mode: Mode = "live"
    model: Short | None = None
    sources: list[Short] = Field(max_length=8)
    platform_sources: list[PlatformSource] = Field(default_factory=list, max_length=2)
    instructions: Notes = ""
    weights: dict[CriterionKey, Annotated[int, Field(ge=0, le=100)]] = Field(default_factory=dict)

    @field_validator("sources", "platform_sources")
    @classmethod
    def unique_sources(cls, value):
        if len(set(value)) != len(value):
            raise ValueError("Source selections must be unique.")
        return value

    @model_validator(mode="after")
    def require_source(self):
        if not self.sources and not self.platform_sources:
            raise ValueError("Choose at least one campaign data source.")
        if self.platform_sources and self.mode != "live":
            raise ValueError("Platform searches require a live campaign.")
        return self


class FeedbackInput(Strict):
    disposition: ReviewChoice
    note: Notes = ""


class CustomSourceInput(Strict):
    name: Short
    url: Annotated[str, Field(min_length=1, max_length=2000)]
    listing_class: Annotated[str, Field(max_length=80, pattern=r"^[A-Za-z_][A-Za-z0-9_-]*$")] | None = None


class DuplicateInput(Strict):
    decision: Literal["merge", "dismiss"]


class Control(Strict):
    action: Literal["launch", "pause", "resume", "cancel", "complete"]


class SearchQuery(Strict):
    category: Short
    location: Short
    keyword: Annotated[str, Field(max_length=120)] = ""


class SearchAction(Strict):
    source: Short
    category: Short
    keyword: Annotated[str, Field(max_length=120)]
    reason: Short


class PageAction(Strict):
    search_id: Short
    reason: Short


class RetrieveAction(Strict):
    source: Short
    lead_id: Short
    record_id: Short
    reason: Short


class AssessAction(Strict):
    lead_ids: list[Short] = Field(min_length=1, max_length=5)
    reason: Short


class StopAction(Strict):
    reason: Short


ACTIONS = {
    "search": SearchAction,
    "page": PageAction,
    "retrieve": RetrieveAction,
    "assess": AssessAction,
    "stop": StopAction,
}


class CriterionAssessment(Strict):
    key: CriterionKey
    status: Literal["supported", "partial", "mismatch", "unknown", "conflict"]
    evidence_ids: list[Short] = Field(max_length=8)


class CandidateAssessment(Strict):
    lead_id: Short
    criteria: list[CriterionAssessment] = Field(max_length=6)
    inference: Annotated[str, Field(max_length=300)]
    inference_evidence_ids: list[Short] = Field(max_length=8)


class AssessmentBatch(Strict):
    leads: list[CandidateAssessment] = Field(min_length=1, max_length=5)

