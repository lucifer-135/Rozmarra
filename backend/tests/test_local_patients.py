from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from rozmarra.api import store
from rozmarra.api.main import app
from rozmarra.config import MODELS_DIR

pytestmark = pytest.mark.skipif(
    not (MODELS_DIR / "e1.json").exists(), reason="The trained models are missing."
)
client = TestClient(app)


@pytest.fixture(autouse=True)
def isolated_storage(tmp_path, monkeypatch):
    """Keep test patients and approvals out of the repository data folders."""
    monkeypatch.setenv("ROZMARRA_LOCAL_DIR", str(tmp_path / "local"))
    monkeypatch.setattr(store, "APPROVALS_FILE", tmp_path / "approvals.sqlite")
    monkeypatch.setattr(store.STORE, "_approvals_ready", False)


def _sample_patient(**overrides) -> dict:
    payload = {
        "given_name": "Meena",
        "family_name": "Kulkarni",
        "given_name_hi": "मीना",
        "family_name_hi": "कुलकर्णी",
        "sex": "female",
        "birth_date": "1974-05-12",
        "city": "Pune",
        "language": "en",
        "fast_word": "व्रत",
        "fasts_kept": ["ekadashi_phalahar"],
        "occupation": "Schoolteacher",
        "diagnosis_date": "2017-04-01",
        "hba1c_percent": 7.8,
        "fasting_glucose_mg_dl": 138,
        "creatinine_mg_dl": 0.9,
        "egfr": 78,
        "weight_kg": 64,
        "height_cm": 158,
        "systolic_bp": 128,
        "diastolic_bp": 80,
        "resting_heart_rate": 74,
        "hypertension": False,
        "chronic_kidney_disease": False,
        "heart_disease": "none",
        "medicines": [
            {"name": "glimepiride", "schedule": [{"time": "08:00", "dose": 2}]},
            {
                "name": "metformin",
                "schedule": [
                    {"time": "08:00", "dose": 500},
                    {"time": "20:30", "dose": 500},
                ],
            },
        ],
        "hypoglycaemia": "none",
        "self_monitoring": "as_needed",
        "physical_labour": "none",
        "frail_or_impaired_cognition": False,
        "support_at_home": True,
        "previous_fasting": "neutral_or_positive",
        "acute_complications": "none",
        "pregnancy": "not_pregnant",
        "fast": {"template_id": "ekadashi_phalahar", "date": "2026-11-05"},
    }
    payload.update(overrides)
    return payload


def test_patient_form_options_provides_templates_medicines_and_enums():
    response = client.get("/api/patient-form-options")
    assert response.status_code == 200
    body = response.json()
    assert len(body["templates"]) == 10
    assert all("id" in t and "name" in t for t in body["templates"])
    glimepiride = next(m for m in body["medicines"] if m["name"] == "glimepiride")
    assert glimepiride["medicine_class"] == "sulfonylurea"
    assert glimepiride["usual_dose"] == 2
    assert glimepiride["allowed_times"]
    enums = body["enums"]
    for key in (
        "sex",
        "language",
        "cyp2c9",
        "heart_disease",
        "hypoglycaemia",
        "self_monitoring",
        "physical_labour",
        "previous_fasting",
        "acute_complications",
        "pregnancy",
    ):
        assert enums[key]
        assert all("value" in item and "label" in item for item in enums[key])


def test_local_patient_validation_returns_clear_full_sentences():
    bad_egfr = client.post("/api/patients", json=_sample_patient(egfr=200))
    assert bad_egfr.status_code == 422
    assert bad_egfr.json()["detail"] == "The eGFR must be between 5 and 150 mL/min/1.73 m²."

    bad_dose = client.post(
        "/api/patients",
        json=_sample_patient(
            medicines=[{"name": "glimepiride", "schedule": [{"time": "08:00", "dose": 50}]}]
        ),
    )
    assert bad_dose.status_code == 422
    assert "largest single dose" in bad_dose.json()["detail"]

    bad_bp = client.post(
        "/api/patients",
        json=_sample_patient(systolic_bp=110, diastolic_bp=120, city="Atlantis"),
    )
    assert bad_bp.status_code == 422
    detail = bad_bp.json()["detail"]
    assert "diastolic blood pressure must be lower" in detail
    assert "selected city is not supported" in detail

    assert client.get("/api/patients/LP-9999/record").status_code == 404
    assert client.put("/api/patients/LP-9999", json=_sample_patient()).status_code == 404
    assert client.delete("/api/patients/LP-9999").status_code == 404


def test_create_edit_and_delete_local_patient_and_missing_defaults(tmp_path):
    created = client.post("/api/patients", json=_sample_patient())
    assert created.status_code == 201
    patient_id = created.json()["patient_id"]
    assert patient_id == "LP-0001"
    assert (tmp_path / "local" / "patients.sqlite").exists()

    stored = client.get(f"/api/patients/{patient_id}/record")
    assert stored.status_code == 200
    record = stored.json()
    assert record["fasting_insulin_uu_ml"] == 10.0
    assert record["cyp2c9"] == "*1/*1"
    assert record["fast"]["template_id"] == "ekadashi_phalahar"

    detail = client.get(f"/api/patients/{patient_id}").json()
    assert detail["source"] == "local"
    assert detail["has_recorded_glucose"] is False
    assert detail["cyp2c9"]["genotype"] == "*1/*1"

    rows = client.get("/api/patients").json()
    assert len(rows) == 5
    local_row = next(r for r in rows if r["patient_id"] == patient_id)
    assert local_row["source"] == "local"
    assert local_row["has_recorded_glucose"] is False
    assert all(r["has_recorded_glucose"] is True for r in rows if r["source"] == "synthetic")
    chances = [r["chance_of_low_during_fast"]["value"] for r in rows]
    assert chances == sorted(chances, reverse=True)

    updated_payload = {**record, "egfr": 54, "cyp2c9": "*1/*3"}
    updated = client.put(f"/api/patients/{patient_id}", json=updated_payload)
    assert updated.status_code == 200
    assert client.get(f"/api/patients/{patient_id}").json()["egfr"] == 54

    deleted = client.delete(f"/api/patients/{patient_id}")
    assert deleted.status_code == 204
    assert client.get(f"/api/patients/{patient_id}").status_code == 404

    second = client.post("/api/patients", json=_sample_patient())
    assert second.status_code == 201
    assert second.json()["patient_id"] == "LP-0002"


def test_local_patient_clinical_workflow_and_cgm_endpoints():
    patient_id = client.post("/api/patients", json=_sample_patient()).json()["patient_id"]

    assert client.get(f"/api/patients/{patient_id}/idf-dar").status_code == 200
    twin = client.get(f"/api/patients/{patient_id}/twin")
    assert twin.status_code == 200
    assert twin.json()["donor"]["source"] == "real_open"

    plan_a = client.get(f"/api/patients/{patient_id}/plans/default").json()
    from_tpl = client.post(
        f"/api/patients/{patient_id}/plans/from-template",
        json={"template_id": "custom", "date": "2026-11-05"},
    )
    assert from_tpl.status_code == 200

    saved = client.put(f"/api/patients/{patient_id}/plans/plan-a", json=plan_a)
    assert saved.status_code == 200
    assert client.get(f"/api/patients/{patient_id}/plans").json()["status"] == "draft"

    sim = client.post(f"/api/patients/{patient_id}/simulate", json=plan_a)
    assert sim.status_code == 200
    assert sim.json()["source"] == "local"

    plan_b = {**plan_a, "plan_name": "Plan B: morning metformin with tea"}
    plan_b["medicines"] = [
        {**m, "time": "2026-11-05T07:30:00"}
        if m["name"] == "metformin" and m["time"].endswith("08:00:00")
        else m
        for m in plan_a["medicines"]
    ]
    cmp_resp = client.post(
        f"/api/patients/{patient_id}/compare",
        json={"plan_a": plan_a, "plan_b": plan_b},
    )
    assert cmp_resp.status_code == 200

    approved = client.post(
        f"/api/patients/{patient_id}/plans/plan-a/approve",
        json={"doctor_name": "Dr Ananya Rao", "plan": plan_a},
    )
    assert approved.status_code == 200
    assert approved.json()["approval_text"].startswith("Approved by Dr Ananya Rao on ")

    doc = client.get(f"/api/patients/{patient_id}/plans/plan-a/document", params={"lang": "en"})
    assert doc.status_code == 200
    assert "This plan was prepared with a research prototype. It is not a prescription." in doc.text
    assert "This is a synthetic patient." not in doc.text
    assert "research prototype" in doc.text

    expected_msg = (
        "This patient has no recorded glucose data. The monitor replay is available only for "
        "patients with a recorded fasting day."
    )
    for path in ("timeseries", "history", "replay"):
        resp = client.get(f"/api/patients/{patient_id}/{path}")
        assert resp.status_code == 404
        assert resp.json()["detail"] == expected_msg

    assert client.delete(f"/api/patients/{patient_id}").status_code == 204
    assert client.get(f"/api/patients/{patient_id}/plans").status_code == 404


def test_synthetic_patients_cannot_be_edited_or_deleted():
    msg = "Synthetic demonstration patients cannot be changed."
    rec_resp = client.get("/api/patients/SY-0001/record")
    assert rec_resp.status_code == 403
    assert rec_resp.json()["detail"] == msg

    edit_resp = client.put("/api/patients/SY-0001", json=_sample_patient())
    assert edit_resp.status_code == 403
    assert edit_resp.json()["detail"] == msg

    del_resp = client.delete("/api/patients/SY-0001")
    assert del_resp.status_code == 403
    assert del_resp.json()["detail"] == msg
