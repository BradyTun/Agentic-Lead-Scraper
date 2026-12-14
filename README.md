# Brady's Scraper

Brady's Scraper is a lead research workspace for B2B teams. An operator approves an Ideal Customer Profile, supplies a target and limits, then reviews companies against source evidence. The Python agent picks its next search, page, detail lookup, or assessment after seeing what earlier actions produced.

[Architecture and execution diagrams](ARCHITECTURE.md)

## Run the workspace

```sh
docker compose up --build
```

Open [Brady's Scraper](http://127.0.0.1:4173). The API is proxied under `/api` and exposes [interactive API docs](http://127.0.0.1:4173/api/docs). PostgreSQL migrations run before the API and worker start.

When reusing an existing Docker database volume, set `POSTGRES_DB`, `POSTGRES_USER`, and `POSTGRES_PASSWORD` in `.env` to the values used when the volume was initialized.

## Campaigns and data sources

**Yangon hospitality** and **Yangon employers** are seeded demo campaigns with 100 sample leads each. All built-in sample profiles target Yangon, Myanmar. Choose a profile and approved ICP to start a live campaign. OpenStreetMap searches named establishments in supported cities including Yangon, and GLEIF searches active organizations by city and optional name. These sources require outbound HTTPS. [OpenStreetMap copyright](https://www.openstreetmap.org/copyright) · [GLEIF API](https://www.gleif.org/en/lei-data/gleif-api)

Open **Data sources** to register a directory page. Supply the final public URL. The app reads organization and establishment JSON-LD. For a static directory with no JSON-LD, provide the CSS class on the links that display company names. The backend verifies crawler rules, reads the page immediately, and fetches it again during research. Pages that load listings only through client-side JavaScript need an equivalent public HTML page. The import keeps unknown location and industry fields blank.

Select **Research model** when creating a campaign or drafting an ICP. The model preference can be saved on a campaign draft before connecting OpenRouter. To enable OpenRouter, copy `.env.example` to `.env`, set `OPENROUTER_API_KEY`, and recreate the API and worker. The picker shows models with compatible tool calls and structured output, along with their rates. Runs save the selected model and rate limits at launch. The default is Qwen3.5 Flash at $0.065 per million input tokens and $0.26 per million output tokens. Local rules remain available without a key. [OpenRouter model](https://openrouter.ai/qwen/qwen3.5-flash-02-23) · [OpenRouter catalog](https://openrouter.ai/docs/api/api-reference/models/get-models)

Use **AI Models** to compare rates and set the workspace default. A per-campaign choice overrides the default.

Set **Maximum duration** in minutes or seconds. The campaign stores the limit in seconds and accepts 15 seconds to 30 minutes. If every ranking source fails, the campaign timeline lists the error for each attempted source. The prepared Google Maps and LinkedIn searches remain available in campaign results when selected.

**Data sources** shows Google Maps and LinkedIn cards with **Live data** badges. Choose **Use in a campaign** to open the campaign form. Both platforms are selected by default under **Campaign data sources**. The results page builds searches from the approved customer categories and campaign location. With `GEOAPIFY_API_KEY` configured, a campaign with Google Maps selected also collects and ranks candidates from the fallback map data.

**Open Google Maps** and **Open LinkedIn** use those prepared searches on the providers' own sites. To load results inside the app, configure `GOOGLE_PLACES_API_KEY` and `GOOGLE_PLACES_PREVIEW_APPROVED=true` for Google Maps, or `BRAVE_SEARCH_API_KEY` for public LinkedIn company-page search. Set `GEOAPIFY_API_KEY` to let the Google Maps panel fall back to Geoapify for supported place categories when Google Places is unavailable. Google Places and LinkedIn search previews are display-only. Ranked leads containing OpenStreetMap or fallback map data are omitted from Excel. [Google Places policies](https://developers.google.com/maps/documentation/places/web-service/policies) · [Geoapify Places API](https://apidocs.geoapify.com/docs/places/places/)

Ranked leads can be **Qualified**, **Potentially Qualified**, or an **Early Match**. An Early Match has evidence for a required criterion and limited overall coverage. Only Qualified leads count toward the campaign target.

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

