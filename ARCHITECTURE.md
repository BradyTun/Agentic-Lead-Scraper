# Brady's Scraper architecture

Brady's Scraper uses the model for choices that depend on context. The worker owns which tools can run, whether the next request fits the budget, what evidence can be used, and when a run stops. Live campaigns can use local decision rules or a selected OpenRouter model.

## Where to make changes

| Area | Location |
| --- | --- |
| HTTP endpoints | `backend/bradys_scraper/api/` contains FastAPI routers for campaigns, profiles and ICPs, lead review, run events, models, and sources. `app.py` registers the routers and middleware. |
| Campaign execution | `backend/bradys_scraper/research/` contains the worker, run state transitions, planning, qualification, and export rules. |
| Data storage | `backend/bradys_scraper/persistence/` contains SQLAlchemy models, sessions, and queries. Alembic revisions live in `backend/migrations/`. |
| Providers | `backend/bradys_scraper/sources/` contains source adapters, their registry, and platform previews. `integrations/` contains OpenRouter and the shared HTTP transport. |
| Demo and evaluation | `backend/bradys_scraper/demo/` contains fixtures, workspace seeding, and offline evaluation. |
| Workspace UI | `frontend/src/app/` contains the navigation and routing. `frontend/src/features/` contains campaigns, overview dashboards, profiles, models, sources, and review. Feature folders own their screens and supporting components. |
| Shared frontend code | `frontend/src/shared/` contains the API client and response types, reusable hooks and UI, and formatting. Global styles live in `frontend/src/styles/`. |

## From an approved ICP to a ranked company

```mermaid
flowchart TD
    U["Operator"] --> WEB["React workspace<br/>Simple / Pro A� Profiles A� Review"]
    WEB -->|"JSON commands and queries"| API["FastAPI"]
    API -->|"Approve immutable ICP"| ICP[("Business profile<br/>ICP versions")]
    API --> REVIEW["Review service"]
    WEB <-->|"Resume from Last-Event-ID"| SSE["Server-Sent Events"]
    SSE --> EVENTS[("Ordered run events")]
    ICP -->|"Freeze profile, rubric, model and limits"| RUN[("Campaign run<br/>Lease A� Deadline A� Checkpoint")]

    RUN -->|"Approved categories and location"| PLATFORM["Campaign platform searches"]
    PLATFORM -->|"Open prepared search"| NATIVE["Google Maps A� LinkedIn"]
    PLATFORM -->|"Load page when requested"| PREVIEW["Google Places or Geoapify<br/>Public LinkedIn company pages"]
    PREVIEW -->|"Attributed results, no-store"| WEB

    WEB ~~~ RUN
    RUN --> CLAIM
    REVIEW ~~~ CLAIM
    PREVIEW ~~~ CLAIM

    subgraph Worker["Python research worker"]
        direction TB
        CLAIM["Claim due run"] --> GUARD{"Continue?"}
        GUARD -->|"Eligible"| CONTEXT["Build context<br/>Yield A� Gaps A� Limits"]
        CONTEXT --> DECIDE["Choose one action"]
        DECIDE --> VALIDATE{"Valid capability,<br/>arguments and state?"}
        VALIDATE -->|"Invalid model action"| REPLAY["Local decision rules"]
        REPLAY --> DECIDE
        VALIDATE -->|"Valid"| BUDGET["Reserve cost under run lock"]
        BUDGET --> DISPATCH{"Action"}
        DISPATCH -->|"Search, page or detail"| REGISTRY["Source adapter registry"]
        DISPATCH -->|"Assess evidence"| ASSESS["Evidence-linked rubric assessment"]
        DISPATCH -->|"Stop"| EVENTS
        GUARD -->|"Pause, cancel or finish"| EVENTS
        ASSESS --> SCORE["Deterministic fit and coverage"]
    end

    MODEL["OpenRouter<br/>Selected model and rate ceilings"] <-->|"Typed actions and usage"| DECIDE
    BUDGET --> LEDGER[("Usage ledger")]
    MODEL <--> ASSESS
    REGISTRY --> DIRECTORY["Wikidata A� OpenStreetMap A� GLEIF<br/>Geoapify for Google Maps research"]
    REGISTRY --> WEBSITE["Registered public directories<br/>Validated URL and crawler rules"]
    DIRECTORY --> POLICY{"Field provenance and<br/>storage / model permissions"}
    WEBSITE --> POLICY
    POLICY --> IDENTITY["Company resolution"]
    POLICY --> EVIDENCE[("Source records and evidence")]
    IDENTITY --> BRANCH[("Company and establishment")]
    IDENTITY --> AMBIGUOUS[("Potential duplicate pair")]
    SCORE --> RANK[("Ranked campaign leads<br/>Assessments A� Feedback")]
    EVIDENCE --> SCORE
    AMBIGUOUS --> REVIEW
    REVIEW --> SCORE
    RANK --> API
    SCORE --> EVENTS
    EVENTS --> CONTEXT

    classDef storage fill:#f1ecff,stroke:#7355c9,color:#272039
    classDef decision fill:#e5f5f0,stroke:#33846b,color:#18392f
    classDef external fill:#fff2dc,stroke:#ae7335,color:#4a341d
    class ICP,RUN,LEDGER,EVENTS,EVIDENCE,BRANCH,AMBIGUOUS,RANK storage
    class GUARD,VALIDATE,DISPATCH,POLICY decision
    class MODEL,DIRECTORY,WEBSITE,NATIVE,PREVIEW external
```

The registry maps ranking source IDs to capabilities and adapters. The worker resolves custom-source IDs from the database when it loads a run. Campaigns save Google Maps and LinkedIn selections as `platform_sources`. With Geoapify configured, launching with Google Maps selected adds `google_maps` to the ranking sources in the run snapshot. The worker collects place evidence from Geoapify for that source. The API derives up to six preview queries from the approved categories, industries, and campaign location.

Preview-only campaigns open prepared searches on the provider sites and can request one page at a time from `POST /api/campaigns/{campaign_id}/platforms/{provider}/results`. Google Maps previews use Places Text Search with a Geoapify fallback. LinkedIn previews use a web search scoped to public company URLs. Responses use `Cache-Control: no-store`. Ranked leads retain source evidence and follow the export allowlist.

## Pro workspace read paths

| View | API and refresh behavior |
| --- | --- |
| Dashboard and Usage | `GET /api/campaigns` supplies the summaries used for date and type filters, targets, market totals, source usage, and the usage ledger. Campaign summaries poll about every two seconds while runs are active and every five seconds otherwise. |
| Campaigns | Selecting a row loads `GET /api/campaigns/{campaign_id}` for its timeline, source calls, and stop reason. Active details refresh about every four seconds. The dedicated run page also listens to `GET /api/runs/{run_id}/events` over SSE. |
| Leads | The selected campaign loads `GET /api/campaigns/{campaign_id}/leads`. Selecting a candidate loads `GET /api/leads/{lead_id}` for rubric checks and supporting facts. While that run is active, these views refresh about every four seconds. |
| AI Models | `GET /api/models` lists compatible models and pricing. `PUT /api/models/default` saves the workspace default. Launch snapshots the chosen model and its rate ceilings. |

The browser applies the Pro date and campaign-type filters to the returned campaign summaries. The Leads view loads a single selected campaign and fetches full evidence for the selected lead.

## Paid request and crash recovery

```mermaid
sequenceDiagram
    autonumber
    actor Operator
    participant API as FastAPI
    participant DB as PostgreSQL
    participant Worker as Research worker
    participant OR as OpenRouter
    participant Source as Source adapter

    Operator->>API: Launch approved campaign
    API->>DB: Persist run snapshot, deadline, Planning event
    Worker->>DB: Claim lease with row lock
    Worker->>DB: Recheck state and reserve model attempt
    alt Budget and deadline permit dispatch
        rect rgba(229, 245, 240, 0.55)
        DB-->>Worker: Reservation committed
        Worker->>OR: Bounded tool-selection request
        alt Response received
            OR-->>Worker: Typed decision and usage
            Worker->>DB: Settle usage and keep valid decision
            Worker->>DB: Record pending action and decision event
            Worker->>DB: Recheck lease, deadline, pause/cancel
            opt Source action allowed
                Worker->>Source: Search, fetch page, or retrieve record
                Source-->>Worker: Records, cursor, or typed failure
                Worker->>DB: Commit evidence, scores, usage, checkpoint
                DB-->>API: Progress event available
                API-->>Operator: SSE event with durable ID
            end
        else Worker exits before settlement
            rect rgba(255, 242, 220, 0.75)
            Note over DB,OR: Provider may have completed and billed the request.
            Worker->>DB: Next worker claims after lease expiry
            Worker->>DB: Mark interrupted attempt as unknown
            Note over Worker,DB: Preserve reservation and resume from last durable action.
            end
        end
        end
    else Request would exceed allowance
        rect rgba(241, 236, 255, 0.55)
        DB-->>Worker: Dispatch denied
        Worker->>DB: Keep partial results and record stop reason
        end
    end
```

Claiming work is separate from dispatch. The lease fences stale workers at commit. If a response is missing, the ledger preserves the worst-case reservation instead of assuming the request was free. A fresh attempt consumes a separate reservation. Requests already admitted may incur a charge after cancellation. The app bounds its wait time and prevents further dispatch at the next boundary.

## Campaign state and review

```mermaid
stateDiagram-v2
    direction TB
    [*] --> Draft
    Draft --> Planning: launch with ranking sources
    Draft --> AwaitingReview: launch with platform searches only
    Planning --> Running: worker claims lease
    Planning --> Paused: pause
    Planning --> AwaitingReview: deadline before dispatch
    Planning --> Cancelled: cancel
    Running --> Paused: pause at boundary
    Running --> AwaitingReview: target, cap or normal exhaustion
    Running --> Cancelled: cancel at boundary
    Running --> Failed: unrecoverable error or total source failure
    Paused --> Running: resume with original deadline
    Paused --> AwaitingReview: original deadline reached
    Paused --> Cancelled: cancel
    AwaitingReview --> Completed: operator completes review
    Completed --> [*]
    Cancelled --> [*]
    Failed --> [*]
```

The campaign target counts qualified companies. Multiple establishments can support the same company without multiplying its count. Unresolved identity and material contradictions are visible as review work. Operator feedback has its own history and leaves model assessment history intact.

The seed command can create two completed Yangon demo campaigns with 100 sample leads each. They are marked **Demo**. Simple mode shows a live qualified-lead total. Pro mode aggregates the campaign type and date range selected by the operator.

## Provenance model

```mermaid
erDiagram
    BUSINESS_PROFILE ||--o{ ICP_VERSION : versions
    ICP_VERSION ||--o{ CAMPAIGN : configures
    CAMPAIGN ||--o| CAMPAIGN_RUN : launches
    CAMPAIGN_RUN ||--o{ CAMPAIGN_LEAD : ranks
    CAMPAIGN_RUN ||--o{ RUN_EVENT : emits
    CAMPAIGN_RUN ||--o{ USAGE_ENTRY : meters
    CAMPAIGN_LEAD ||--o{ ASSESSMENT : versions
    CAMPAIGN_LEAD ||--o{ FEEDBACK : receives
    CAMPAIGN_LEAD ||--o{ DUPLICATE_REVIEW : left_candidate
    CAMPAIGN_LEAD ||--o{ DUPLICATE_REVIEW : right_candidate
    COMPANY ||--o{ CAMPAIGN_LEAD : qualifies
    COMPANY ||--o{ ESTABLISHMENT : operates
    COMPANY ||--o{ SOURCE_RECORD : links
    ESTABLISHMENT o|--o{ SOURCE_RECORD : identifies
    SOURCE_RECORD ||--o{ EVIDENCE : supports
```

- Assessment data references only evidence for that run. Fit is the weighted average of known criteria. Coverage is the weight of known criteria divided by total weight. A mandatory mismatch, ambiguity, or coverage gap can block qualification even when known criteria score well.
- The source record carries provider and mode. Each evidence item carries field, retrieval time, policy permissions, and an optional expiry. The worker passes only model-eligible evidence to OpenRouter.
- The evaluator runs the same scoring and execution code against labeled demo records. Its fixed and adaptive runs show how source decisions and research depth affect results under the same limits.
