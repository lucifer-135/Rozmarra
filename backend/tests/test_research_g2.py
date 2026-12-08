from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from rozmarra.fasting.meals import FoodCategory
from rozmarra.research.g2 import (
    arx_features_at,
    fit_arx_person,
    g2_result,
    level2_labels_from_cgm,
    predict_arx,
    render_report_markdown,
    threshold_for_false_alerts,
)
from rozmarra.twin.fit import PatientData
from rozmarra.twin.medicines import Dose, Meal


def _synthetic_per_person(
    n_persons: int,
    l1_events: int,
    l1_twin: int,
    l1_comp: int,
    l2_events: int,
    l2_twin: int,
    l2_comp: int,
    parkes_pairs: int,
    parkes_twin: int,
    parkes_comp: int,
) -> pd.DataFrame:
    rows = []
    for i in range(n_persons):
        rows.append(
            {
                "person_id": f"P-{i:03d}",
                "l1_events": l1_events,
                "l1_detected_twin": l1_twin,
                "l1_detected_cgm_only": l1_comp,
                "l1_detected_last_reading": max(0, l1_comp - 1),
                "l1_detected_arx": max(0, l1_comp - 1),
                "l2_events": l2_events,
                "l2_detected_twin": l2_twin,
                "l2_detected_cgm_only": l2_comp,
                "l2_detected_last_reading": max(0, l2_comp - 1),
                "l2_detected_arx": max(0, l2_comp - 1),
                "parkes_pairs": parkes_pairs,
                "parkes_zone_a_twin": parkes_twin,
                "parkes_zone_a_arx": parkes_comp,
                "parkes_zone_a_last_reading": max(0, parkes_comp - 1),
            }
        )
    return pd.DataFrame(rows)


def test_threshold_for_false_alerts_uses_training_rows_only():
    minutes = np.arange(0, 10 * 1440, 15)
    n = len(minutes)
    rng = np.random.default_rng(7)
    train_scores = rng.uniform(0.0, 1.0, size=n)
    train_y = np.zeros(n, dtype=int)
    train_y[:20] = 1
    train_scores[:20] = 0.99
    train_frame = pd.DataFrame({"patient_id": "P-01", "minute": minutes})
    steps = np.full(n, 15)

    threshold = threshold_for_false_alerts(train_frame, train_y, train_scores, steps, target_fa=0.5)
    assert 0.0 < threshold < 1.0

    from rozmarra.ml.alerts import raise_alerts

    alerts = raise_alerts(train_frame, train_scores, threshold)
    fa_per_day = float((alerts & (train_y == 0)).sum()) / (np.sum(steps) / 1440.0)
    assert fa_per_day <= 0.5

    # Changing test rows must never alter the threshold chosen from training rows.
    test_frame = pd.DataFrame({"patient_id": "P-02", "minute": np.arange(0, 2880, 15)})
    test_scores = np.full(len(test_frame), 0.999)
    threshold_after = threshold_for_false_alerts(
        train_frame, train_y, train_scores, steps, target_fa=0.5
    )
    assert threshold_after == threshold
    test_alerts = raise_alerts(test_frame, test_scores, threshold_after)
    assert test_alerts.any()

    # Negative glucose risk scores (-mg/dL) also respect the 0.5 false alert limit on training rows.
    neg_scores = -rng.uniform(70.0, 200.0, size=n)
    neg_scores[:20] = -71.0
    neg_threshold = threshold_for_false_alerts(
        train_frame, train_y, neg_scores, steps, target_fa=0.5, rise=np.inf
    )
    neg_alerts = raise_alerts(train_frame, neg_scores, neg_threshold, rise=np.inf)
    assert float((neg_alerts & (train_y == 0)).sum()) / (np.sum(steps) / 1440.0) <= 0.5


def test_arx_features_and_fit_use_no_values_after_forecast_time():
    cgm_minutes = np.arange(0, 1000, 5, dtype=float)
    cgm_values = 120.0 + 10.0 * np.sin(cgm_minutes / 60.0)
    meals = [Meal(200.0, 45.0, FoodCategory.MIXED), Meal(270.0, 30.0, FoodCategory.FAST_ABSORBING)]
    doses = [
        Dose(180.0, "regular_insulin", 6.0),
        Dose(250.0, "metformin", 500.0),
        Dose(290.0, "insulin_glargine", 10.0),
    ]
    query = np.array([300.0])

    base = arx_features_at(cgm_minutes, cgm_values, 5, meals, doses, query)

    # Mutate CGM, meals and doses strictly after minute 300.
    future_cgm = cgm_values.copy()
    future_cgm[cgm_minutes > 300.0] = 399.0
    future_meals = meals + [Meal(305.0, 120.0, FoodCategory.FAST_ABSORBING)]
    future_doses = doses + [Dose(305.0, "regular_insulin", 40.0)]

    mutated = arx_features_at(cgm_minutes, future_cgm, 5, future_meals, future_doses, query)
    np.testing.assert_allclose(base, mutated, equal_nan=True)

    # Fit ARX on fitting days (split_minute = 700) and verify held-out days never affect the fit.
    def make_patient(values: np.ndarray) -> PatientData:
        return PatientData(
            patient_id="P-ARX",
            dataset="CGMacros",
            start=pd.Timestamp("2026-01-01 00:00:00"),
            minutes=1000,
            cgm_minute=cgm_minutes.astype(int),
            cgm_value=values,
            interval_min=5,
            meals=meals,
            doses=doses,
            mets=np.ones(1000),
            body_weight=70.0,
            I_b=10.0,
            egfr=90.0,
            cr_factor=1.0,
            fasting_glucose=110.0,
            split_minute=700,
        )

    held_out_mutated = cgm_values.copy()
    held_out_mutated[cgm_minutes >= 700] = 350.0
    patient_a = make_patient(cgm_values)
    coef_a = fit_arx_person([patient_a])
    coef_b = fit_arx_person([make_patient(held_out_mutated)])
    assert coef_a is not None and coef_b is not None
    np.testing.assert_allclose(coef_a, coef_b)

    preds = predict_arx(patient_a, coef_a, np.array([300.0, 750.0]))
    assert preds.shape == (2,)
    assert np.isfinite(preds).all()
    fallback = predict_arx(patient_a, None, np.array([300.0]))
    assert fallback[0] == pytest.approx(cgm_values[cgm_minutes == 300.0][0])


def test_level2_run_label_requires_15_minutes_without_gaps():
    # Single reading below 54 mg/dL at minute 100 is not a level 2 event.
    minutes_5 = np.arange(0, 160, 5)
    single_low = np.full(len(minutes_5), 110.0)
    single_low[20] = 50.0
    assert level2_labels_from_cgm(minutes_5, single_low, 5, minutes_5).sum() == 0

    # Two readings (10 minutes) below 54 mg/dL at 5-minute spacing are not enough.
    two_low = np.full(len(minutes_5), 110.0)
    two_low[20:22] = 51.0
    assert level2_labels_from_cgm(minutes_5, two_low, 5, minutes_5).sum() == 0

    # Three readings (15 minutes) starting at minute 100 mark minutes 40..95 as positive.
    three_low = np.full(len(minutes_5), 110.0)
    three_low[20:23] = [53.0, 51.0, 52.0]
    labels = level2_labels_from_cgm(minutes_5, three_low, 5, minutes_5)
    assert list(minutes_5[labels == 1]) == list(range(40, 100, 5))

    # A gap splits readings below 54 mg/dL so no 15-minute run is formed.
    gapped_minutes = np.array([0, 30, 60, 90, 95, 120, 125, 150])
    gapped_values = np.array([110.0, 110.0, 110.0, 50.0, 51.0, 50.0, 110.0, 110.0])
    assert level2_labels_from_cgm(gapped_minutes, gapped_values, 5, gapped_minutes).sum() == 0

    # At 15-minute spacing, two readings in a row below 54 mg/dL form a level 2 event.
    minutes_15 = np.arange(0, 180, 15)
    values_15 = np.full(len(minutes_15), 110.0)
    values_15[8:10] = [52.0, 50.0]  # starts at minute 120
    labels_15 = level2_labels_from_cgm(minutes_15, values_15, 15, minutes_15)
    assert list(minutes_15[labels_15 == 1]) == [60, 75, 90, 105]


def test_g2_result_pass_fail_not_testable_and_level2_descriptive():
    # Pass: >= 60 level 1 events, >= 30 level 2 events, twin wins on all three endpoints.
    passing = _synthetic_per_person(
        n_persons=20,
        l1_events=4,
        l1_twin=3,
        l1_comp=1,
        l2_events=2,
        l2_twin=2,
        l2_comp=0,
        parkes_pairs=20,
        parkes_twin=16,
        parkes_comp=10,
    )
    res_pass = g2_result(passing, n_boot=200)
    assert res_pass["status"] == "pass"
    assert res_pass["level2_decisive"] is True
    assert res_pass["endpoints"]["level1_sensitivity"]["gain_ci_95"][0] > 0
    assert res_pass["endpoints"]["level2_sensitivity"]["gain_ci_95"][0] > 0
    assert res_pass["endpoints"]["parkes_zone_a"]["gain_ci_95"][0] > 0

    # Fail: >= 60 level 1 events and >= 30 level 2 events, twin loses on Parkes zone A.
    failing = _synthetic_per_person(
        n_persons=20,
        l1_events=4,
        l1_twin=3,
        l1_comp=1,
        l2_events=2,
        l2_twin=2,
        l2_comp=0,
        parkes_pairs=20,
        parkes_twin=10,
        parkes_comp=15,
    )
    res_fail = g2_result(failing, n_boot=200)
    assert res_fail["status"] == "fail"
    assert res_fail["endpoints"]["parkes_zone_a"]["passed"] is False

    # Not testable: fewer than 60 level 1 events (59 total).
    not_testable = _synthetic_per_person(
        n_persons=20,
        l1_events=3,
        l1_twin=3,
        l1_comp=0,
        l2_events=2,
        l2_twin=2,
        l2_comp=0,
        parkes_pairs=20,
        parkes_twin=16,
        parkes_comp=10,
    )
    not_testable.loc[0, "l1_events"] = 2
    not_testable.loc[0, "l1_detected_twin"] = 2
    assert int(not_testable["l1_events"].sum()) == 59
    res_nt = g2_result(not_testable, n_boot=200)
    assert res_nt["status"] == "not testable"

    # Level 2 descriptive: >= 60 level 1 events, < 30 level 2 events (20 total).
    # Twin loses on level 2, but wins on level 1 and Parkes zone A, so G2 passes.
    l2_desc = _synthetic_per_person(
        n_persons=20,
        l1_events=4,
        l1_twin=3,
        l1_comp=1,
        l2_events=1,
        l2_twin=0,
        l2_comp=1,
        parkes_pairs=20,
        parkes_twin=16,
        parkes_comp=10,
    )
    res_desc = g2_result(l2_desc, n_boot=200)
    assert res_desc["level2_decisive"] is False
    assert res_desc["endpoints"]["level2_sensitivity"]["status"] == "descriptive"
    assert res_desc["status"] == "pass"


def test_render_report_markdown_includes_required_sections():
    table = _synthetic_per_person(
        n_persons=20,
        l1_events=4,
        l1_twin=3,
        l1_comp=1,
        l2_events=1,
        l2_twin=0,
        l2_comp=1,
        parkes_pairs=20,
        parkes_twin=16,
        parkes_comp=10,
    )
    result = g2_result(table, n_boot=200)
    auprc = {
        "level1": {
            "twin": {"estimate": 0.23, "ci_95": [0.18, 0.29]},
            "cgm_only": {"estimate": 0.21, "ci_95": [0.16, 0.27]},
            "last_reading": {"estimate": 0.18, "ci_95": [0.13, 0.24]},
            "arx": {"estimate": 0.19, "ci_95": [0.14, 0.25]},
        },
        "level2": {
            "twin": {"estimate": 0.05, "ci_95": [0.02, 0.09]},
            "cgm_only": {"estimate": 0.04, "ci_95": [0.01, 0.08]},
            "last_reading": {"estimate": 0.03, "ci_95": [0.01, 0.06]},
            "arx": {"estimate": 0.03, "ci_95": [0.01, 0.06]},
        },
    }
    md = render_report_markdown({"result": result, "auprc": auprc, "created_on": "2026-12-08"})
    lower = md.lower()
    assert "exploratory" in lower
    assert "open data" in lower
    assert "recurrent neural network" in lower
    assert "54 mg/dl" in lower
    assert "descriptive" in lower
