from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from rozmarra import __version__
from rozmarra.api import store
from rozmarra.api.main import app
from rozmarra.config import MODELS_DIR

pytestmark = pytest.mark.skipif(
    not (MODELS_DIR / "e1.json").exists(), reason="The trained models are missing."
)
client = TestClient(app)


@pytest.fixture(autouse=True)
def isolated_storage(tmp_path, monkeypatch):
    monkeypatch.setenv("ROZMARRA_LOCAL_DIR", str(tmp_path / "local"))
    monkeypatch.setattr(store, "APPROVALS_FILE", tmp_path / "approvals.sqlite")
    monkeypatch.setattr(store.STORE, "_approvals_ready", False)


def test_config_reports_full_mode_by_default(monkeypatch):
    monkeypatch.delenv("ROZMARRA_MODE", raising=False)
    response = client.get("/api/config")
    assert response.status_code == 200
    assert response.json() == {"mode": "full", "version": __version__}
    assert client.get("/api/patients/SY-0002/replay").status_code == 200


def test_research_mode_gates_monitor_approval_and_text_message(monkeypatch):
    plan = client.get("/api/patients/SY-0003/plans/default").json()
    assert (
        client.post(
            "/api/patients/SY-0003/plans/plan-a/approve",
            json={"doctor_name": "Ananya Rao", "plan": plan},
        ).status_code
        == 200
    )

    monkeypatch.setenv("ROZMARRA_MODE", "research")
    cfg = client.get("/api/config")
    assert cfg.status_code == 200
    assert cfg.json() == {"mode": "research", "version": __version__}

    hidden_message = "This feature is not part of the research release."

    replay_resp = client.get("/api/patients/SY-0002/replay")
    assert replay_resp.status_code == 404
    assert replay_resp.json()["detail"] == hidden_message

    approve_resp = client.post(
        "/api/patients/SY-0003/plans/plan-a/approve",
        json={"doctor_name": "Ananya Rao", "plan": plan},
    )
    assert approve_resp.status_code == 404
    assert approve_resp.json()["detail"] == hidden_message

    text_resp = client.get(
        "/api/patients/SY-0003/plans/plan-a/document",
        params={"format": "text"},
    )
    assert text_resp.status_code == 404
    assert text_resp.json()["detail"] == hidden_message

    # Everything else still works in research mode.
    assert client.get("/api/patients").status_code == 200
    assert client.get("/api/patients/SY-0001").status_code == 200
    assert client.get("/api/patients/SY-0001/timeseries").status_code == 200
    assert client.get("/api/patients/SY-0001/history").status_code == 200
    assert client.get("/api/patients/SY-0001/idf-dar").status_code == 200
    assert client.get("/api/patients/SY-0001/twin").status_code == 200
    assert client.post("/api/patients/SY-0001/simulate", json=plan).status_code == 200
    html_resp = client.get("/api/patients/SY-0003/plans/plan-a/document")
    assert html_resp.status_code == 200
