from fastapi import APIRouter, HTTPException
from sqlalchemy import text

from bradys_scraper import settings
from bradys_scraper.research.contracts import Short, Strict
from bradys_scraper.persistence.database import transaction
from bradys_scraper.integrations.openrouter import CATALOG_FALLBACK, model_catalog, model_configuration

from .common import default_model


router = APIRouter()


def available_models():
    catalog = model_catalog() if settings.MODEL_KEY else CATALOG_FALLBACK
    return {**catalog, settings.MODEL: model_configuration()}


@router.get("/api/models")
def models():
    options = available_models()
    with transaction() as session:
        return {"default_model": default_model(session),
                "models": sorted(options.values(), key=lambda row: (float(row["output"]), float(row["input"]), row["model"]))}


class DefaultModel(Strict):
    model: Short


@router.put("/api/models/default")
def set_default_model(body: DefaultModel):
    if body.model not in available_models():
        raise HTTPException(422, "Choose a model from the available catalog.")
    with transaction() as session:
        session.execute(text(
            "INSERT INTO workspace_settings (name, value) VALUES ('default_model', :model) "
            "ON CONFLICT (name) DO UPDATE SET value = excluded.value"
        ), {"model": body.model})
    return {"default_model": body.model}
