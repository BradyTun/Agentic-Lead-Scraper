from time import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine

from bradys_scraper import api, database, worker
from bradys_scraper.api import app
from bradys_scraper.database import Base, Run, transaction
from bradys_scraper.worker import ResearchWorker
from bradys_scraper.sources import adapters


@pytest.fixture
def client(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'test.sqlite'}")
    monkeypatch.setattr(database, "engine", engine)
    monkeypatch.setattr(api, "registry", adapters(include_fixtures=True))
    monkeypatch.setattr(worker, "adapters", lambda: adapters(include_fixtures=True))
    monkeypatch.setenv("BRADYS_SCRAPER_RAISE_WORKER_ERRORS", "1")
    Base.metadata.create_all(engine)
    with TestClient(app) as test_client:
        yield test_client
    engine.dispose()


def campaign(client, scenario="pos", **overrides):
    sample = client.post(f"/api/examples/{scenario}").json()
    icp_id = sample["icp"]["id"]
    assert client.post(f"/api/icps/{icp_id}/approve").status_code == 200
    response = client.post("/api/campaigns", json={
        "name": f"{scenario} research", "icp_id": icp_id, "location": "Manchester", "mode": "replay",
        "sources": ["google_maps", "linkedin"], **overrides,
    })
    assert response.status_code == 201, response.text
    return response.json()


def control(client, campaign_id, action):
    response = client.post(f"/api/campaigns/{campaign_id}/control", json={"action": action})
    assert response.status_code == 200, response.text
    return response.json()


def drain(client, launched, worker=None, maximum=80):
    worker = worker or ResearchWorker()
    final = launched
    for _ in range(maximum):
        with transaction() as session:
            run = session.get(Run, launched["run_id"])
            run.next_at = time() - 1
        worker.tick()
        final = client.get(f"/api/campaigns/{launched['id']}").json()
        if final["state"] not in {"Running", "Planning"}:
            break
    return final
