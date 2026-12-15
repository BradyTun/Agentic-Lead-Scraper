from fastapi import APIRouter
from sqlalchemy import text

from bradys_scraper.persistence.database import transaction


router = APIRouter()


@router.get("/api/health")
def health():
    with transaction() as session:
        session.execute(text("SELECT 1"))
    return {"status": "ok"}
