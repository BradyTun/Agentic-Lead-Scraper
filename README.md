<div align="center">

# Brady's Scraper

**An adaptive, evidence-driven AI agent for B2B lead discovery.**

Research companies against an approved Ideal Customer Profile (ICP), within explicit time and cost limits, and review the evidence behind every qualification decision.

![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-TypeScript-149ECA?logo=react&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

[Quick start](#run-the-workspace) · [Architecture](ARCHITECTURE.md) · [Data sources](#campaigns-and-data-sources) · [Evaluation](#develop-and-verify)

</div>

## Why this project exists

Traditional lead scrapers collect records using predetermined searches. Brady's Scraper instead adapts its next research action to earlier results, remaining evidence gaps and campaign constraints. The goal is not simply to collect more records, but to discover companies that fit a specific business need and explain why they qualify.

The model proposes context-dependent actions; the Python worker controls their execution. The system also supports local decision rules without an LLM API key.

## Product capabilities

| Capability | What it does |
| :--- | :--- |
| Business profiles & ICP | Draft, approve and version customer qualification criteria. |
| Adaptive discovery | Select searches, pagination, detail retrieval and assessment based on prior outcomes. |
| Evidence-based ranking | Track provenance, calculate deterministic fit and coverage, and flag missing or contradictory evidence. |
| Campaign controls | Set qualification targets, time limits, model selection and cost boundaries; pause or cancel runs. |
| Human review | Inspect source evidence, resolve potential duplicates and provide feedback without overwriting assessment history. |
| Observability | Stream durable run events, inspect decisions and outcomes, and optionally emit OpenTelemetry traces. |
| Export | Export eligible ranked leads to Excel, subject to source-specific restrictions. |

## Agentic workflow

```mermaid
flowchart TB
    A[Approve ICP] --> B[Freeze campaign settings]
    B --> C[Build research context]
    C --> D[Select next action]
    D --> E{Validate action and budget}
    E -->|Admitted| F[Search or assess]
    F --> G[Persist evidence and scores]
    G --> H{Stop condition met?}
    H -->|No| C
    H -->|Yes| I[Human review]
    E -->|Limit reached| I
```

This is a simplified view of the research loop. See [ARCHITECTURE.md](ARCHITECTURE.md) for the actual execution, state, crash recovery and provenance diagrams.

## Engineering highlights

- **Bounded autonomy:** typed model actions, capability validation, deterministic fallback rules and state-aware dispatch.
- **Cost-aware execution:** usage reservations under a run lock, rate ceilings and conservative accounting for interrupted paid requests.
- **Recoverable workers:** database-backed leases, durable checkpoints and stale-worker fencing.
- **Traceable decisions:** criterion-level evidence, separate fit and coverage scores, qualification gates and reviewable identity resolution.
- **Resumable progress:** ordered server-sent events, with replay via Last-Event-ID.
- **Evaluation:** fixed-strategy versus adaptive replay on labeled demo records under matching constraints.

## Technology stack

| Layer | Technology |
| :--- | :--- |
| Web application | React, TypeScript, Vite |
| API | Python, FastAPI, Pydantic, Uvicorn |
| Research engine | Python worker, typed tool actions, OpenRouter or local rules |
| Persistence | SQLAlchemy, PostgreSQL 16, SQLite for local development, Alembic |
| Integrations | HTTPX, public directory adapters, optional provider APIs |
| Deployment & verification | Docker Compose, Nginx, pytest, Playwright, OpenTelemetry |

## Source integrations at a glance

| Source | Role |
| :--- | :--- |
| Wikidata, OpenStreetMap, GLEIF | Public discovery adapters for research and ranking, subject to availability and source policy. |
| Registered public directories | Organization and establishment JSON-LD or supported static HTML links, with crawler-rule checks. |
| Google Maps | Prepared native searches and optional Google Places previews. When configured, Geoapify also supplies map evidence for ranked campaigns. |
| LinkedIn | Prepared native searches and optional public company-page previews. |

Google Places and LinkedIn previews are display-only. Source provenance and permissions determine which evidence may be stored, sent to models or exported. See [source configuration](#campaigns-and-data-sources) for details.

## Explore the implementation

| File | Responsibility |
| :--- | :--- |
| [worker.py](backend/bradys_scraper/worker.py) | Research execution and run lifecycle |
| [strategy.py](backend/bradys_scraper/strategy.py) | Research decision strategy |
| [model.py](backend/bradys_scraper/model.py) | Model integration |
| [qualification.py](backend/bradys_scraper/qualification.py) | Qualification and scoring |
| [repository.py](backend/bradys_scraper/repository.py) | Persistence and run operations |
| [evaluate.py](backend/bradys_scraper/evaluate.py) | Offline evaluation |
| [API](backend/bradys_scraper/api.py) | FastAPI endpoints |
| [Frontend](frontend/src/) | Campaign workspace and review UI |
| [Tests](backend/tests/) | Backend test suite |

## System design

```mermaid
flowchart TB
    browser["Operator · React workspace<br/>Simple mode and Pro dashboards"]
    edge["Web entry point · Nginx or Vite<br/>Forward requests under /api"]
    launch["FastAPI launch<br/>Validate approved ICP, sources, model and limits"]
    snapshot[("PostgreSQL / SQLite<br/>Persist immutable run snapshot and initial event")]
    claim["Research worker<br/>Claim next due run under a lease"]
    plan["Action planner<br/>OpenRouter typed decision or local rules"]
    checks["Dispatch policy<br/>Validate capability, lease, deadline and spend"]
    sources["Source adapters<br/>HTTPS directory, registry and map lookups"]
    rank["Evidence processing<br/>Deduplicate companies, score fit and coverage"]
    commit[("Atomic commit<br/>Leads, evidence, usage, checkpoint and events")]
    review["FastAPI read paths<br/>Poll campaign summaries, stream SSE and export eligible leads"]
    preview["On-demand discovery<br/>Maps and public company-page previews"]

    browser --> edge --> launch --> snapshot --> claim --> plan --> checks
    checks -->|"Admitted action"| sources --> rank --> commit
    checks -.->|"Pause, cancel or stop"| commit
    commit -.->|"Next eligible action"| claim
    commit --> review
    review -.->|"JSON responses and SSE"| browser
    launch -.->|"Preview-only flow"| preview

    classDef storage fill:#ede9fe,stroke:#7c59b7,color:#241736
    classDef guard fill:#e1f5ee,stroke:#3e8b70,color:#183b2f
    classDef integration fill:#ffeed9,stroke:#aa7548,color:#422a15
    class snapshot,commit storage
    class checks guard
    class plan,sources,preview integration
```

The database is the handoff between the API and worker. The API saves an approved rubric, selected model, and run limits at launch. The worker commits evidence, scores, and a checkpoint as it progresses. Pro mode polls campaign summaries, and the campaign run page streams ordered events over SSE. [Architecture and execution diagrams](ARCHITECTURE.md)

## Run the workspace

```sh
git clone https://github.com/BradyTun/Agentic-Lead-Scraper.git
cd Agentic-Lead-Scraper
docker compose up --build
```

Open [Brady's Scraper](http://127.0.0.1:4173). The API is proxied under `/api` and exposes [interactive API docs](http://127.0.0.1:4173/api/docs). PostgreSQL migrations run before the API and worker start.

When reusing an existing Docker database volume, set `POSTGRES_DB`, `POSTGRES_USER`, and `POSTGRES_PASSWORD` in `.env` to the values used when the volume was initialized.

## Overview modes

Open [Pro mode](http://127.0.0.1:4173/#overview?mode=pro) or [Simple mode](http://127.0.0.1:4173/#overview?mode=simple) directly. The browser remembers the last mode.

| Pro view | What it shows |
| --- | --- |
| **Dashboard** | Live totals, an interactive activity chart, qualification outcomes, source and model usage, run health, lead targets, target markets, and the campaign queue. |
| **Campaigns** | Search, status filters, and sorting by recency, qualified leads, or spend. Select a row to inspect target progress, source calls, stop reason, and recent run activity. |
| **Leads** | Search and filter the ranked candidates from one campaign. Sort by fit or coverage, then select a lead to inspect its qualification checks and source evidence. |
| **Usage** | Budgets, reported charges, reserved spend, input and output tokens, and a per-campaign usage ledger. |

The date and campaign-type filters apply across Pro views. Selecting a market opens the Campaigns view filtered to that location. Use **Review ranked leads** to open the workflow for operator feedback and export.

## Campaigns and data sources

**Yangon hospitality** and **Yangon employers** are seeded demo campaigns with 100 sample leads each. All built-in sample profiles target Yangon, Myanmar. Choose a profile and approved ICP to start a live campaign. OpenStreetMap searches named establishments in supported cities including Yangon, and GLEIF searches active organizations by city and optional name. These sources require outbound HTTPS. [OpenStreetMap copyright](https://www.openstreetmap.org/copyright) · [GLEIF API](https://www.gleif.org/en/lei-data/gleif-api)

Open **Data sources** to register a directory page. Supply the final public URL. The app reads organization and establishment JSON-LD. For a static directory with no JSON-LD, provide the CSS class on the links that display company names. The backend verifies crawler rules, reads the page immediately, and fetches it again during research. Pages that load listings only through client-side JavaScript need an equivalent public HTML page. The import keeps unknown location and industry fields blank.

Select **Research model** when creating a campaign or drafting an ICP. The model preference can be saved on a campaign draft before connecting OpenRouter. To enable OpenRouter, copy `.env.example` to `.env`, set `OPENROUTER_API_KEY`, and recreate the API and worker. The picker shows models with compatible tool calls and structured output, along with their rates. Runs save the selected model and rate limits at launch. The default is Qwen3.5 Flash at $0.065 per million input tokens and $0.26 per million output tokens. Local rules remain available without a key. [OpenRouter model](https://openrouter.ai/qwen/qwen3.5-flash-02-23) · [OpenRouter catalog](https://openrouter.ai/docs/api/api-reference/models/get-models)

Use **AI Models** to compare rates and set the workspace default. A per-campaign choice overrides the default.

Set **Maximum duration** in minutes or seconds. The campaign stores the limit in seconds and accepts 15 seconds to 30 minutes. If every ranking source fails, the campaign timeline lists the attempted sources and their errors.

Choose **Use in a campaign** on a Data sources card to open the campaign form. Both platforms are selected by default under **Campaign data sources**. A preview-only campaign prepares searches from the approved categories and campaign location. With `GEOAPIFY_API_KEY` configured, selecting Google Maps adds fallback map data as a ranking source. Ranked results show the candidates and their source records.

**Open Google Maps** and **Open LinkedIn** use those prepared searches on the providers' own sites. To load results inside the app, configure `GOOGLE_PLACES_API_KEY` and `GOOGLE_PLACES_PREVIEW_APPROVED=true` for Google Maps, or `BRAVE_SEARCH_API_KEY` for public LinkedIn company-page search. Set `GEOAPIFY_API_KEY` to let the Google Maps panel fall back to Geoapify for supported place categories when Google Places is unavailable. Google Places and LinkedIn search previews are display-only. Ranked leads containing OpenStreetMap or fallback map data are omitted from Excel. [Google Places policies](https://developers.google.com/maps/documentation/places/web-service/policies) · [Geoapify Places API](https://apidocs.geoapify.com/docs/places/places/)

Ranked leads can be **Qualified**, **Potentially Qualified**, or an **Early Match**. An Early Match has evidence for a required criterion and limited overall coverage. Only Qualified leads count toward the campaign target. **Evidence coverage** is the share of rubric weight that could be assessed. If industry and location account for 80% of the rubric, candidates with evidence for those same two criteria can all have 80% coverage.

## Develop and verify

With Python 3.12 and Node.js 22.12 or newer installed, a local SQLite database can run the workspace.

```sh
# Terminal 1
cd backend
python -m pip install -r requirements-dev.txt
alembic upgrade head
python -m bradys_scraper.seed_demo
python -m uvicorn bradys_scraper.api:app --port 8000

# Terminal 2, from the same backend directory
python -m bradys_scraper.worker

# Terminal 3
cd frontend
npm ci
npm run dev -- --port 4173
```

Run backend tests and the benchmark from `backend/`:

```sh
python -m pytest -q
python -m bradys_scraper.evaluate
```

Add `--model` to the evaluation command to run paid OpenRouter comparisons against demo records. The baseline uses a fixed source and category order with shallow collection. The adaptive replay uses outcome-dependent search, pagination, and detail retrieval with the same qualification rules and campaign limits. The small labeled catalog demonstrates workflow behavior. Evidence-reference support checks that scored criteria cite valid facts. Demo labels stand in for acceptance in offline cost metrics.

Run the browser checks from `frontend/` with the app running:

```sh
npx playwright install chromium
npm test
npm run build
```

Set `BRADYS_SCRAPER_TRACE_CONSOLE=1` on the worker to emit OpenTelemetry spans locally. The timeline shows decisions and outcomes. Structured logs and request spans use campaign and attempt IDs and omit raw prompts, credentials, and source payloads.

## Scope and limitations

- The seeded campaigns contain sample data, not verified live leads or production performance measurements.
- Offline evaluation demonstrates behavior on a small labeled catalog; it does not establish real-world accuracy or business conversion rates.
- Live provider availability, API credentials, quotas and source permissions affect research results.
- Cancellation stops subsequent dispatch at execution boundaries; a paid request already admitted can still incur a charge.
- Docker Compose is configured for local access. Review deployment security, secrets and access controls before exposing the workspace publicly.
- This repository does not currently include an explicit license file.

## Author

Built by [Kyaw Ko Ko Tun (Brady)](https://github.com/BradyTun) · [Portfolio](https://kyawkokotun.com)

