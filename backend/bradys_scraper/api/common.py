from fastapi import HTTPException

from bradys_scraper import settings
from bradys_scraper.persistence.models import WorkspaceSetting


def load(session, model, identifier, message):
    row = session.get(model, identifier)
    if not row:
        raise HTTPException(404, message)
    return row


def default_model(session):
    choice = session.get(WorkspaceSetting, "default_model")
    return choice.value if choice else settings.MODEL
