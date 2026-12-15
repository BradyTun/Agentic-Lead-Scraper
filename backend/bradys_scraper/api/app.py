from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from bradys_scraper.observability import setup

from . import campaigns, events, health, leads, models, platforms, profiles, source_config


setup()
app = FastAPI(title="Brady's Scraper", version="1.0.0", docs_url="/api/docs", openapi_url="/api/openapi.json")


@app.middleware("http")
async def protect_local_service(request: Request, call_next):
    if request.method not in {"GET", "HEAD", "OPTIONS"} and request.headers.get("sec-fetch-site") == "cross-site":
        return JSONResponse({"detail": "Cross-site writes are disabled."}, status_code=403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


for routes in (health, source_config, models, profiles, campaigns, leads, events, platforms):
    app.include_router(routes.router)
