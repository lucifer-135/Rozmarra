"""Exploratory code for test G2: does the twin add anything beyond the glucose readings?

G2 compares the twin-informed gradient-boosted model (LightGBM) with a CGM-only
gradient-boosted model, the last glucose reading, a per-person linear autoregressive
model with exogenous inputs (ARX) and a small PyTorch gated recurrent unit (GRU)
network on held-out days of the real open datasets.

For the 60-minute glucose forecast in the Parkes endpoint, the twin starts from the
ensemble state-update filter and takes the forecast median, and the version 3.1
trend-matched twin forecast is reported alongside it. Every model uses only inputs
recorded at or before the forecast time, with equal tuning budget (fixed settings,
without test-fold tuning). Alert thresholds are chosen solely on each fold's training
rows to give at most 0.5 false alerts per patient per day there.
"""

from __future__ import annotations

import json
from collections import defaultdict
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score

from rozmarra.config import RANDOM_SEED, REPORTS_DIR
from rozmarra.medicines import get_medicine
from rozmarra.ml.alerts import REPEAT_MIN, REPEAT_RISE, event_runs, raise_alerts
from rozmarra.ml.datasets import FEATURE_DIR
from rozmarra.ml.evaluate import ABLATION, REAL_FEATURES, person_groups
from rozmarra.ml.labels import LEVEL2_MG_DL, find_events
from rozmarra.ml.train import fit_model
from rozmarra.research.gru import (
    GRID_OFFSETS_MIN,
    GRU_FEATURES_PER_STEP,
    build_patient_sequences,
    fit_gru,
    predict_gru,
    require_torch,
)
from rozmarra.synth.split import person_of
from rozmarra.twin import model
from rozmarra.twin.fit import (
    PatientData,
    baseline_glucose,
    forecast_pairs,
    forecast_windows,
    twin_simulator,
)
from rozmarra.twin.medicines import Dose, Meal
from rozmarra.twin.parkes import parkes_zones
from rozmarra.twin.profiles import load_twins
from rozmarra.twin.report import load_all
from rozmarra.twin.simulate import TwinProfile
from rozmarra.twin.state_filter import (
    EnsembleState,
    filtered_start,
    forecast_from_filter,
    run_filter,
)

HORIZON_MIN = 60
TARGET_FALSE_ALERTS_PER_DAY = 0.5
MIN_LEVEL1_EVENTS = 60
MIN_LEVEL2_EVENTS = 30
BOOTSTRAPS = 2000
ARX_LAGS_MIN = (15, 30, 60)
ARX_MIN_FIT_ROWS = 10
GLUCOSE_MIN_MG_DL = 10.0
GLUCOSE_MAX_MG_DL = 600.0

CGM_ONLY_FEATURES = ABLATION["CGM alone"]
EVENT_MODELS = ("twin", "cgm_only", "last_reading", "arx", "gru")
EVENT_COMPARATORS = ("cgm_only", "last_reading", "arx", "gru")
PARKES_MODELS = ("twin", "arx", "last_reading")
PARKES_COMPARATORS = ("arx", "last_reading")
MODEL_LABELS = {
    "twin": "Twin LightGBM",
    "cgm_only": "CGM-only LightGBM",
    "last_reading": "Last reading",
    "arx": "Per-person ARX",
    "gru": "Small GRU",
}


def _is_insulin(name: str) -> bool:
    try:
        return get_medicine(name).is_insulin
    except KeyError:
        return "insulin" in name.lower()


def _round(value: float | None, digits: int = 3) -> float | None:
    return None if value is None or not np.isfinite(value) else round(float(value), digits)


def level2_labels_from_cgm(
    minutes: np.ndarray,
    values: np.ndarray,
    interval_min: int,
    query_minutes: np.ndarray,
    horizon_min: int = HORIZON_MIN,
) -> np.ndarray:
    """Return 1 at query minutes where a >=15-minute run below 54 mg/dL starts in (t, t+horizon].

    A single reading below 54 mg/dL or readings separated by a gap never count as a level 2
    event. When a feature table only holds a point flag below 54 mg/dL, this derives the
    15-minute run label directly from the CGM series.
    """
    events = find_events(
        minutes,
        values,
        interval_min,
        threshold=LEVEL2_MG_DL,
        below=True,
        level2_threshold=None,
    )
    starts = np.array([event.start for event in events], dtype=float)
    queries = np.asarray(query_minutes, dtype=float)
    if len(starts) == 0:
        return np.zeros(len(queries), dtype=int)
    in_horizon = (starts[None, :] > queries[:, None]) & (
        starts[None, :] <= queries[:, None] + horizon_min
    )
    return np.any(in_horizon, axis=1).astype(int)


def arx_features_at(
    cgm_minutes: np.ndarray,
    cgm_values: np.ndarray,
    interval_min: int,
    meals: list[Meal],
    doses: list[Dose],
    points: np.ndarray,
) -> np.ndarray:
    """Build causal ARX features at each query minute using only inputs at or before that minute.

    Columns: cgm_now, cgm_now - cgm(t-15), cgm_now - cgm(t-30), cgm_now - cgm(t-60),
    carbs in (t-60, t], carbs in (t-180, t-60], insulin in (t-120, t], insulin in (t-360, t-120].
    """
    cgm_m = np.asarray(cgm_minutes, dtype=float)
    cgm_v = np.asarray(cgm_values, dtype=float)
    if len(cgm_m) > 1 and np.any(np.diff(cgm_m) < 0):
        order = np.argsort(cgm_m)
        cgm_m, cgm_v = cgm_m[order], cgm_v[order]

    meal_m = np.array([m.minute for m in meals], dtype=float)
    meal_g = np.array([m.carbs_g for m in meals], dtype=float)
    insulin_doses = [d for d in doses if _is_insulin(d.name)]
    dose_m = np.array([d.minute for d in insulin_doses], dtype=float)
    dose_u = np.array([d.amount for d in insulin_doses], dtype=float)

    queries = np.asarray(points, dtype=float)
    out = np.full((len(queries), 4 + 4), np.nan, dtype=float)
    stale_lag = max(interval_min, 15)

    for row, t in enumerate(queries):
        end = int(np.searchsorted(cgm_m, t, side="right"))
        if end == 0 or t - cgm_m[end - 1] > interval_min:
            continue
        cgm_0 = float(cgm_v[end - 1])
        if not np.isfinite(cgm_0):
            continue
        diffs = []
        for lag in ARX_LAGS_MIN:
            target = t - lag
            pos = int(np.searchsorted(cgm_m[:end], target, side="right")) - 1
            if pos >= 0 and target - cgm_m[pos] <= stale_lag and np.isfinite(cgm_v[pos]):
                diffs.append(cgm_0 - float(cgm_v[pos]))
            else:
                diffs.append(0.0)
        past_meals = meal_m <= t
        c_0_60 = float(meal_g[past_meals & (meal_m > t - 60.0)].sum()) if len(meal_m) else 0.0
        c_60_180 = (
            float(meal_g[past_meals & (meal_m <= t - 60.0) & (meal_m > t - 180.0)].sum())
            if len(meal_m)
            else 0.0
        )
        past_doses = dose_m <= t
        i_0_120 = float(dose_u[past_doses & (dose_m > t - 120.0)].sum()) if len(dose_m) else 0.0
        i_120_360 = (
            float(dose_u[past_doses & (dose_m <= t - 120.0) & (dose_m > t - 360.0)].sum())
            if len(dose_m)
            else 0.0
        )
        out[row] = [cgm_0, *diffs, c_0_60, c_60_180, i_0_120, i_120_360]
    return out


def _target_at_horizon(
    cgm_minutes: np.ndarray, cgm_values: np.ndarray, points: np.ndarray, horizon_min: int
) -> np.ndarray:
    targets = np.full(len(points), np.nan, dtype=float)
    n = len(cgm_minutes)
    if n == 0:
        return targets
    for i, t in enumerate(points):
        goal = t + horizon_min
        idx = int(np.searchsorted(cgm_minutes, goal))
        best_dist = np.inf
        best_val = np.nan
        for cand in (idx - 1, idx):
            if 0 <= cand < n:
                dist = abs(float(cgm_minutes[cand]) - float(goal))
                if dist <= 2.0 and dist < best_dist:
                    best_dist = dist
                    best_val = float(cgm_values[cand])
        targets[i] = best_val
    return targets


def fit_arx_person(
    records: list[PatientData],
    horizon_min: int = HORIZON_MIN,
    min_rows: int = ARX_MIN_FIT_ROWS,
) -> np.ndarray | None:
    """Fit a person's 60-minute ARX model by least squares strictly on fitting days."""
    xs, ys = [], []
    for data in records:
        # Require both t and t + horizon_min to fall strictly before split_minute.
        fit_points = data.cgm_minute[data.cgm_minute + horizon_min < data.split_minute]
        if len(fit_points) == 0:
            continue
        x = arx_features_at(
            data.cgm_minute, data.cgm_value, data.interval_min, data.meals, data.doses, fit_points
        )
        y = _target_at_horizon(data.cgm_minute, data.cgm_value, fit_points, horizon_min)
        valid = np.isfinite(x).all(axis=1) & np.isfinite(y)
        if valid.any():
            xs.append(x[valid])
            ys.append(y[valid])
    if not xs:
        return None
    X = np.vstack(xs)
    y_all = np.concatenate(ys)
    if len(y_all) < min_rows:
        return None
    design = np.column_stack([np.ones(len(X)), X])
    coef, *_ = np.linalg.lstsq(design, y_all, rcond=None)
    return coef


def predict_arx(data: PatientData, coef: np.ndarray | None, points: np.ndarray) -> np.ndarray:
    """Predict 60-minute glucose for a patient using only causal inputs at or before each point."""
    x = arx_features_at(
        data.cgm_minute, data.cgm_value, data.interval_min, data.meals, data.doses, points
    )
    cgm_0 = x[:, 0]
    if coef is None:
        return np.where(
            np.isfinite(cgm_0), np.clip(cgm_0, GLUCOSE_MIN_MG_DL, GLUCOSE_MAX_MG_DL), np.nan
        )
    design = np.column_stack([np.ones(len(x)), x])
    valid = np.isfinite(x).all(axis=1)
    pred = np.full(len(points), np.nan, dtype=float)
    if valid.any():
        pred[valid] = np.clip(design[valid] @ coef, GLUCOSE_MIN_MG_DL, GLUCOSE_MAX_MG_DL)
    return pred


def profile_from_twin(data: PatientData, twin: dict) -> TwinProfile:
    """Build the TwinProfile of a fitted twin dictionary for state filtering."""
    if "fitted_names" in twin and "log_mean" in twin and "log_cov" in twin:
        names = tuple(twin["fitted_names"])
        log_mean = np.asarray(twin["log_mean"], dtype=float)
        log_cov = np.asarray(twin["log_cov"], dtype=float)
    else:
        fitted = twin["fitted"]
        names = tuple(n for n in model.FITTED_NAMES if n in fitted) or model.FITTED_NAMES
        log_mean = np.array([np.log(fitted.get(n, model.CENTRES[n])) for n in names], dtype=float)
        log_cov = np.zeros((len(names), len(names)), dtype=float)
    return TwinProfile(
        G_b=float(twin.get("G_b", baseline_glucose(data))),
        I_b=float(twin.get("I_b", data.I_b)),
        body_weight=float(twin.get("body_weight", data.body_weight)),
        egfr=float(twin.get("egfr", data.egfr)),
        cr_factor=float(twin.get("cr_factor", data.cr_factor)),
        cyp_factor=1.0,
        names=names,
        log_mean=log_mean,
        log_cov=log_cov,
        source="fitted twin",
    )


def filtered_parkes_forecast(
    data: PatientData,
    twin: dict,
    starts: np.ndarray,
    seed: int = RANDOM_SEED,
) -> np.ndarray:
    """Return 60-minute filtered median glucose forecasts at the given start minutes."""
    starts_arr = np.asarray(starts, dtype=int)
    if len(starts_arr) == 0:
        return np.empty(0, dtype=float)
    profile = profile_from_twin(data, twin)
    result = run_filter(
        profile=profile,
        cgm_minutes=data.cgm_minute,
        cgm_values=data.cgm_value,
        meals=data.meals,
        doses=data.doses,
        start_minute=int(starts_arr.max()),
        mets=data.mets,
        seed=seed,
    )
    index_by_minute = {int(m): idx for idx, m in enumerate(result.minutes)}
    preds = np.empty(len(starts_arr), dtype=float)
    for i, s in enumerate(starts_arr):
        start = int(s)
        if start in index_by_minute:
            k = index_by_minute[start]
            mets_at_start = float(data.mets[start]) if 0 <= start < len(data.mets) else 1.0
            state = EnsembleState(
                minute=start,
                G=result.G[:, k],
                X=result.X[:, k],
                I=result.I[:, k],
                parameters=result.state.parameters,
                meals=tuple(m for m in result.state.meals if m.minute <= start),
                doses=tuple(d for d in result.state.doses if d.minute <= start),
                body_weight=result.state.body_weight,
                cyp_factor=result.state.cyp_factor,
                kidney_factor=result.state.kidney_factor,
                mets_at_start=mets_at_start,
                before_start_min=result.state.before_start_min,
            )
        else:
            state = filtered_start(
                profile=profile,
                cgm_minutes=data.cgm_minute,
                cgm_values=data.cgm_value,
                meals=data.meals,
                doses=data.doses,
                start_minute=start,
                mets=data.mets,
                seed=seed,
            )
        preds[i] = float(
            forecast_from_filter(state, HORIZON_MIN, include_noise=False).p50[HORIZON_MIN]
        )
    return preds


def _count_false_alerts_sorted(
    patients_sorted: np.ndarray,
    minutes_sorted: np.ndarray,
    scores_sorted: np.ndarray,
    neg_sorted: np.ndarray,
    threshold: float,
    rise: float,
) -> int:
    """Fast exact false-alert count matching rozmarra.ml.alerts.raise_alerts."""
    active = np.flatnonzero(scores_sorted >= threshold)
    false_alerts = 0
    last_patient = None
    last_minute = -np.inf
    last_chance = 0.0
    for idx in active:
        patient = patients_sorted[idx]
        if patient != last_patient:
            last_patient = patient
            last_minute = -np.inf
            last_chance = 0.0
        minute = minutes_sorted[idx]
        score = scores_sorted[idx]
        if minute - last_minute >= REPEAT_MIN or score >= last_chance + rise:
            if neg_sorted[idx]:
                false_alerts += 1
            last_minute = minute
            last_chance = score
    return false_alerts


def threshold_for_false_alerts(
    frame: pd.DataFrame,
    y: np.ndarray,
    score: np.ndarray,
    step,
    target_fa: float = TARGET_FALSE_ALERTS_PER_DAY,
    rise: float = REPEAT_RISE,
) -> float:
    """Choose the lowest threshold on training rows with false alerts/patient-day <= target_fa."""
    scores = np.asarray(score, dtype=float)
    y_arr = np.asarray(y, dtype=int)
    steps = np.broadcast_to(np.asarray(step, dtype=float), (len(frame),))
    days = float(np.sum(steps) / 1440.0)
    finite_scores = scores[np.isfinite(scores)]
    if len(finite_scores) == 0 or days <= 0:
        return 0.0

    patients = frame["patient_id"].to_numpy()
    minutes = frame["minute"].to_numpy()
    order = np.lexsort((minutes, patients))
    p_ord = patients[order]
    m_ord = minutes[order]
    s_ord = scores[order]
    neg_ord = y_arr[order] == 0

    unique_scores = np.unique(finite_scores)
    if len(unique_scores) <= 200:
        candidates = unique_scores
    else:
        grid = np.concatenate([np.linspace(0.0, 0.95, 60), np.linspace(0.95, 1.0, 140)])
        candidates = np.unique(np.quantile(finite_scores, grid))

    # Coarse-to-fine search over sorted candidates.
    if len(candidates) > 40:
        coarse_idx = np.unique(np.linspace(0, len(candidates) - 1, 30, dtype=int))
        hit = None
        for pos, c_idx in enumerate(coarse_idx):
            fa = _count_false_alerts_sorted(
                p_ord, m_ord, s_ord, neg_ord, float(candidates[c_idx]), rise
            )
            if fa / days <= target_fa:
                hit = pos
                break
        if hit is None:
            return float(unique_scores[-1] + 1e-6)
        lo = int(coarse_idx[max(0, hit - 1)])
        hi = int(coarse_idx[hit])
        fine = candidates[lo : hi + 1]
    else:
        fine = candidates

    for threshold in fine:
        fa = _count_false_alerts_sorted(p_ord, m_ord, s_ord, neg_ord, float(threshold), rise)
        if fa / days <= target_fa:
            return float(threshold)
    return float(unique_scores[-1] + 1e-6)


def _bootstrap_endpoint(
    counts: np.ndarray,
    total_den: int,
    arms: tuple[str, ...],
    comparators: tuple[str, ...],
    n_boot: int,
    seed: int,
) -> dict:
    """Compute observed shares, gain over best comparator, and paired person-bootstrap 95% CIs."""
    n_persons = len(counts)
    totals = counts.sum(axis=0)
    den_total = int(totals[0])
    if n_persons == 0 or den_total == 0:
        return {
            "total": total_den,
            "shares": {arm: None for arm in arms},
            "ci_95": {arm: None for arm in arms},
            "best_comparator": None,
            "gain_over_best": None,
            "gain_ci_95": None,
            "passed": False,
        }

    shares = {arm: float(totals[i + 1] / den_total) for i, arm in enumerate(arms)}
    best_comp = max(comparators, key=lambda c: shares[c])
    best_col = 1 + arms.index(best_comp)
    gain = shares["twin"] - shares[best_comp]

    rng = np.random.default_rng(seed)
    boot_arms: dict[str, list[float]] = {arm: [] for arm in arms}
    boot_gain: list[float] = []
    for _ in range(n_boot):
        chosen = rng.choice(n_persons, size=n_persons, replace=True)
        summed = counts[chosen].sum(axis=0)
        den = summed[0]
        if den <= 0:
            continue
        for i, arm in enumerate(arms):
            boot_arms[arm].append(float(summed[i + 1] / den))
        boot_gain.append(float((summed[1] - summed[best_col]) / den))

    def interval(values: list[float]) -> list[float] | None:
        if len(values) < n_boot * 0.5:
            return None
        return [
            round(float(np.percentile(values, 2.5)), 4),
            round(float(np.percentile(values, 97.5)), 4),
        ]

    ci_95 = {arm: interval(boot_arms[arm]) for arm in arms}
    gain_ci = interval(boot_gain)
    passed = gain_ci is not None and gain_ci[0] > 0.0
    return {
        "total": total_den,
        "shares": {arm: _round(val, 4) for arm, val in shares.items()},
        "ci_95": ci_95,
        "best_comparator": best_comp,
        "gain_over_best": _round(gain, 4),
        "gain_ci_95": gain_ci,
        "passed": bool(passed),
    }


def g2_result(
    per_person: pd.DataFrame,
    n_boot: int = BOOTSTRAPS,
    seed: int = RANDOM_SEED,
) -> dict:
    """Apply the G2 pass, fail, not-testable, and level-2-descriptive rules to per-person counts."""
    total_l1 = int(per_person["l1_events"].sum()) if len(per_person) else 0
    total_l2 = int(per_person["l2_events"].sum()) if len(per_person) else 0
    total_parkes = int(per_person["parkes_pairs"].sum()) if len(per_person) else 0

    l1_cols = ["l1_events", *(f"l1_detected_{m}" for m in EVENT_MODELS)]
    l2_cols = ["l2_events", *(f"l2_detected_{m}" for m in EVENT_MODELS)]
    pk_cols = ["parkes_pairs", *(f"parkes_zone_a_{m}" for m in PARKES_MODELS)]

    l1_res = _bootstrap_endpoint(
        per_person[l1_cols].to_numpy(dtype=float) if len(per_person) else np.empty((0, 6)),
        total_l1,
        EVENT_MODELS,
        EVENT_COMPARATORS,
        n_boot,
        seed,
    )
    l2_res = _bootstrap_endpoint(
        per_person[l2_cols].to_numpy(dtype=float) if len(per_person) else np.empty((0, 6)),
        total_l2,
        EVENT_MODELS,
        EVENT_COMPARATORS,
        n_boot,
        seed + 1,
    )
    pk_res = _bootstrap_endpoint(
        per_person[pk_cols].to_numpy(dtype=float) if len(per_person) else np.empty((0, 4)),
        total_parkes,
        PARKES_MODELS,
        PARKES_COMPARATORS,
        n_boot,
        seed + 2,
    )
    pk_unfiltered_res = None
    if "parkes_zone_a_twin_unfiltered" in per_person.columns:
        pk_unfiltered_cols = [
            "parkes_pairs",
            "parkes_zone_a_twin_unfiltered",
            *(f"parkes_zone_a_{m}" for m in PARKES_COMPARATORS),
        ]
        pk_unfiltered_res = _bootstrap_endpoint(
            per_person[pk_unfiltered_cols].to_numpy(dtype=float)
            if len(per_person)
            else np.empty((0, 4)),
            total_parkes,
            PARKES_MODELS,
            PARKES_COMPARATORS,
            n_boot,
            seed + 3,
        )
        pk_unfiltered_res["status"] = "descriptive"

    testable = total_l1 >= MIN_LEVEL1_EVENTS and total_parkes > 0
    level2_decisive = total_l2 >= MIN_LEVEL2_EVENTS
    l1_res["status"] = "decisive" if testable else "not_testable"
    pk_res["status"] = "decisive" if testable else "not_testable"
    l2_res["status"] = "decisive" if (testable and level2_decisive) else "descriptive"

    if not testable:
        status = "not testable"
    else:
        decisive = [l1_res, pk_res] + ([l2_res] if level2_decisive else [])
        status = "pass" if all(ep["passed"] for ep in decisive) else "fail"

    false_alerts_summary = {}
    for prefix in ("l1", "l2"):
        days_col = f"{prefix}_days"
        if days_col in per_person.columns and per_person[days_col].sum() > 0:
            total_days = float(per_person[days_col].sum())
            false_alerts_summary[prefix] = {
                m: _round(float(per_person[f"{prefix}_false_alerts_{m}"].sum()) / total_days, 3)
                for m in EVENT_MODELS
                if f"{prefix}_false_alerts_{m}" in per_person.columns
            }

    endpoints = {
        "level1_sensitivity": l1_res,
        "level2_sensitivity": l2_res,
        "parkes_zone_a": pk_res,
    }
    if pk_unfiltered_res is not None:
        endpoints["parkes_zone_a_without_filter"] = pk_unfiltered_res

    return {
        "status": status,
        "testable": testable,
        "persons": int(len(per_person)),
        "level1_events": total_l1,
        "level2_events": total_l2,
        "level2_decisive": level2_decisive,
        "parkes_pairs": total_parkes,
        "min_level1_events": MIN_LEVEL1_EVENTS,
        "min_level2_events": MIN_LEVEL2_EVENTS,
        "endpoints": endpoints,
        "test_false_alerts_per_patient_day": false_alerts_summary,
    }


def _auprc_with_intervals(
    frame: pd.DataFrame,
    y_col: str,
    score_cols: dict[str, str],
    n_boot: int,
    seed: int,
) -> dict[str, dict]:
    y = frame[y_col].astype(int).to_numpy()
    scores = {name: frame[col].to_numpy(dtype=float) for name, col in score_cols.items()}
    estimates = {
        name: _round(float(average_precision_score(y, s)), 4) if len(np.unique(y)) >= 2 else None
        for name, s in scores.items()
    }
    groups = person_groups(frame)
    keys = list(groups)
    rng = np.random.default_rng(seed)
    boot: dict[str, list[float]] = {name: [] for name in score_cols}
    for _ in range(n_boot):
        chosen = rng.choice(len(keys), size=len(keys), replace=True)
        index = np.concatenate([groups[keys[c]] for c in chosen])
        y_b = y[index]
        if len(np.unique(y_b)) < 2:
            continue
        for name, s in scores.items():
            boot[name].append(float(average_precision_score(y_b, s[index])))

    out = {}
    for name in score_cols:
        vals = boot[name]
        ci = (
            [round(float(np.percentile(vals, 2.5)), 4), round(float(np.percentile(vals, 97.5)), 4)]
            if len(vals) >= n_boot * 0.5
            else None
        )
        out[name] = {"estimate": estimates[name], "ci_95": ci}
    return out


def _accumulate_event_counts(
    per_person_dict: dict[str, dict],
    prefix: str,
    test: pd.DataFrame,
    y: np.ndarray,
    steps: np.ndarray,
    scores: dict[str, np.ndarray],
    thresholds: dict[str, float],
    rises: dict[str, float],
) -> None:
    if test.empty:
        return
    runs = event_runs(test, y, steps)
    alerts = {m: raise_alerts(test, scores[m], thresholds[m], rise=rises[m]) for m in EVENT_MODELS}
    persons = test["patient_id"].map(person_of).to_numpy()
    for person in np.unique(persons):
        mask = persons == person
        entry = per_person_dict[str(person)]
        p_runs = runs[mask]
        ids = np.unique(p_runs[p_runs >= 0])
        entry[f"{prefix}_events"] += int(len(ids))
        entry[f"{prefix}_days"] += float(steps[mask].sum() / 1440.0)
        neg = y[mask] == 0
        for m in EVENT_MODELS:
            p_alert = alerts[m][mask]
            detected = sum(bool(p_alert[p_runs == r].any()) for r in ids)
            entry[f"{prefix}_detected_{m}"] += int(detected)
            entry[f"{prefix}_false_alerts_{m}"] += int((p_alert & neg).sum())


def evaluate_real_g2(
    real_table: pd.DataFrame,
    datas: list[PatientData],
    twins: list[dict],
    n_boot: int = BOOTSTRAPS,
    seed: int = RANDOM_SEED,
) -> dict:
    """Run the full exploratory G2 evaluation on real open data."""
    require_torch()
    by_patient = {d.patient_id: d for d in datas}
    by_person_data: dict[str, list[PatientData]] = defaultdict(list)
    for d in datas:
        by_person_data[person_of(d.patient_id)].append(d)

    arx_coefs = {person: fit_arx_person(records) for person, records in by_person_data.items()}

    rows = real_table[real_table["usable_e1"]].reset_index(drop=True)
    arx_forecast = np.full(len(rows), np.nan, dtype=float)
    gru_sequences = np.zeros(
        (len(rows), len(GRID_OFFSETS_MIN), GRU_FEATURES_PER_STEP), dtype=np.float32
    )
    level2_label = (
        rows["label_e1_54"].copy()
        if "label_e1_54" in rows.columns
        else pd.Series(0, index=rows.index)
    )
    for pid, idx in rows.groupby("patient_id").groups.items():
        if pid not in by_patient:
            continue
        data = by_patient[pid]
        pts = rows.loc[idx, "minute"].to_numpy()
        arx_forecast[idx] = predict_arx(data, arx_coefs.get(person_of(pid)), pts)
        gru_sequences[idx] = build_patient_sequences(data, pts)
        l2 = level2_labels_from_cgm(data.cgm_minute, data.cgm_value, data.interval_min, pts)
        level2_label.loc[idx] = l2

    rows["arx_glucose_60"] = np.where(
        np.isfinite(arx_forecast), arx_forecast, rows["cgm_now"].to_numpy(dtype=float)
    )
    rows["label_level2"] = level2_label
    rows["usable_level2"] = (
        rows["usable_e1_54"].fillna(True).astype(bool) if "usable_e1_54" in rows.columns else True
    ) & rows["label_level2"].notna()

    per_person: dict[str, dict] = defaultdict(
        lambda: {
            "l1_events": 0,
            "l1_days": 0.0,
            **{f"l1_detected_{m}": 0 for m in EVENT_MODELS},
            **{f"l1_false_alerts_{m}": 0 for m in EVENT_MODELS},
            "l2_events": 0,
            "l2_days": 0.0,
            **{f"l2_detected_{m}": 0 for m in EVENT_MODELS},
            **{f"l2_false_alerts_{m}": 0 for m in EVENT_MODELS},
            "parkes_pairs": 0,
            **{f"parkes_zone_a_{m}": 0 for m in PARKES_MODELS},
            "parkes_zone_a_twin_unfiltered": 0,
        }
    )

    rises = {
        "twin": REPEAT_RISE,
        "cgm_only": REPEAT_RISE,
        "last_reading": np.inf,
        "arx": np.inf,
        "gru": REPEAT_RISE,
    }
    pooled_parts = []
    for fold in sorted(rows["fold"].unique()):
        train = rows[rows["fold"] != fold]
        test = rows[(rows["fold"] == fold) & rows["held_out_day"]].copy()
        if test.empty or train["label_e1"].sum() < 10:
            continue
        train_steps = np.where(train["dataset"] == "ShanghaiT2DM", 15, 5)
        test_steps = np.where(test["dataset"] == "ShanghaiT2DM", 15, 5)
        train_idx = train.index.to_numpy()
        test_idx = test.index.to_numpy()

        twin_model = fit_model(
            train, REAL_FEATURES, "label_e1", f"g2_twin_fold{fold}", event_step=train_steps
        )
        cgm_model = fit_model(
            train, CGM_ONLY_FEATURES, "label_e1", f"g2_cgm_fold{fold}", event_step=train_steps
        )
        gru_model = fit_gru(
            gru_sequences[train_idx],
            train["label_e1"].to_numpy(),
            train["patient_id"],
            seed=seed + int(fold),
        )
        train_scores = {
            "twin": twin_model.predict(train),
            "cgm_only": cgm_model.predict(train),
            "last_reading": -train["cgm_now"].to_numpy(dtype=float),
            "arx": -train["arx_glucose_60"].to_numpy(dtype=float),
            "gru": predict_gru(gru_model, gru_sequences[train_idx]),
        }
        test_scores = {
            "twin": twin_model.predict(test),
            "cgm_only": cgm_model.predict(test),
            "last_reading": -test["cgm_now"].to_numpy(dtype=float),
            "arx": -test["arx_glucose_60"].to_numpy(dtype=float),
            "gru": predict_gru(gru_model, gru_sequences[test_idx]),
        }

        y_train_l1 = train["label_e1"].astype(int).to_numpy()
        y_test_l1 = test["label_e1"].astype(int).to_numpy()
        thr_l1 = {
            m: threshold_for_false_alerts(
                train,
                y_train_l1,
                train_scores[m],
                train_steps,
                TARGET_FALSE_ALERTS_PER_DAY,
                rises[m],
            )
            for m in EVENT_MODELS
        }
        _accumulate_event_counts(
            per_person, "l1", test, y_test_l1, test_steps, test_scores, thr_l1, rises
        )

        l2_tr_mask = train["usable_level2"].to_numpy()
        l2_te_mask = test["usable_level2"].to_numpy()
        train_l2 = train[l2_tr_mask]
        test_l2 = test[l2_te_mask]
        y_train_l2 = train_l2["label_level2"].astype(int).to_numpy()
        y_test_l2 = test_l2["label_level2"].astype(int).to_numpy()
        thr_l2 = {
            m: threshold_for_false_alerts(
                train_l2,
                y_train_l2,
                train_scores[m][l2_tr_mask],
                train_steps[l2_tr_mask],
                TARGET_FALSE_ALERTS_PER_DAY,
                rises[m],
            )
            for m in EVENT_MODELS
        }
        _accumulate_event_counts(
            per_person,
            "l2",
            test_l2,
            y_test_l2,
            test_steps[l2_te_mask],
            {m: test_scores[m][l2_te_mask] for m in EVENT_MODELS},
            thr_l2,
            rises,
        )

        for m in EVENT_MODELS:
            test[f"score_{m}"] = test_scores[m]
        pooled_parts.append(test)

    fitted_twins = {t["patient_id"]: t for t in twins}
    for data in datas:
        if data.patient_id not in fitted_twins:
            continue
        twin_record = fitted_twins[data.patient_id]
        forecasts = forecast_windows(data)
        if not len(forecasts):
            continue
        pairs = forecast_pairs(twin_simulator(data), twin_record["fitted"], forecasts)
        if HORIZON_MIN not in pairs:
            continue
        hit_rows, _ = np.nonzero((forecasts.offsets == HORIZON_MIN) & forecasts.mask)
        starts = forecasts.starts[hit_rows]
        measured = pairs[HORIZON_MIN]["measured"]
        person = person_of(data.patient_id)
        arx_pred = predict_arx(data, arx_coefs.get(person), starts)
        filtered_twin = filtered_parkes_forecast(data, twin_record, starts, seed=seed)
        preds = {
            "twin": filtered_twin,
            "arx": np.where(np.isfinite(arx_pred), arx_pred, pairs[HORIZON_MIN]["last_value"]),
            "last_reading": pairs[HORIZON_MIN]["last_value"],
        }
        entry = per_person[person]
        entry["parkes_pairs"] += int(len(measured))
        for m in PARKES_MODELS:
            entry[f"parkes_zone_a_{m}"] += int(np.sum(parkes_zones(measured, preds[m]) == "A"))
        entry["parkes_zone_a_twin_unfiltered"] += int(
            np.sum(parkes_zones(measured, pairs[HORIZON_MIN]["twin"]) == "A")
        )

    person_df = pd.DataFrame(
        [{"person_id": pid, **vals} for pid, vals in sorted(per_person.items())]
    )
    result = g2_result(person_df, n_boot=n_boot, seed=seed)

    pooled = pd.concat(pooled_parts, ignore_index=True) if pooled_parts else rows.iloc[:0].copy()
    score_cols = {m: f"score_{m}" for m in EVENT_MODELS}
    auprc = {
        "level1": _auprc_with_intervals(pooled, "label_e1", score_cols, n_boot, seed + 10)
        if len(pooled)
        else {},
        "level2": _auprc_with_intervals(
            pooled[pooled["usable_level2"]], "label_level2", score_cols, n_boot, seed + 11
        )
        if len(pooled) and pooled["usable_level2"].any()
        else {},
    }

    today = date.today()
    return {
        "test": "G2",
        "source": "real_open",
        "exploratory": True,
        "created_on": today.isoformat(),
        "created_on_text": f"{today.day} {today.strftime('%B %Y')}",
        "horizon_minutes": HORIZON_MIN,
        "target_false_alerts_per_patient_day": TARGET_FALSE_ALERTS_PER_DAY,
        "result": result,
        "auprc": auprc,
    }


def _fmt_ci(ci: list[float] | None, percent: bool = False) -> str:
    if ci is None:
        return "not available"
    if percent:
        return f"{ci[0]:.1%} to {ci[1]:.1%}"
    return f"{ci[0]:.3f} to {ci[1]:.3f}"


def render_report_markdown(payload: dict) -> str:
    """Render a short, plain-language research report in Indian English."""
    res = payload["result"]
    auprc = payload["auprc"]
    l1 = res["endpoints"]["level1_sensitivity"]
    l2 = res["endpoints"]["level2_sensitivity"]
    pk = res["endpoints"]["parkes_zone_a"]
    date_text = payload.get("created_on_text", payload.get("created_on", ""))

    lines = [
        "# Test G2 report: does the twin add anything beyond the glucose readings?",
        "",
        f"Date: {date_text}. Data source: real open data (ShanghaiT2DM and CGMacros, normal days, "
        "not fasting days). Because the team has already analysed this open data, every test and "
        "number in this report is exploratory.",
        "",
        f"Overall G2 status on real open data: **{res['status']}**.",
        "",
        "## What was tested",
        "",
        "The analysis evaluates 60-minute prediction on held-out days across five folds grouped by "
        "person, using only readings, meals and insulin doses recorded at or before the forecast "
        "time. Every model uses fixed settings without tuning on test folds:",
        "",
        "- Twin LightGBM: uses CGM, CGM history, twin, wearable and meal-context features (leaving "
        "out the sparse health record, as in `evaluate_real`).",
        "- CGM-only LightGBM: uses CGM and CGM history features alone.",
        "- Last reading: uses the negative of the current CGM reading for risk and the current CGM "
        "reading for the 60-minute glucose forecast.",
        "- Per-person ARX: fits a linear least-squares model of glucose 60 minutes ahead per "
        "person on that person's fitting days from recent CGM readings, carbohydrates and insulin "
        "recorded at or before the forecast time, using its negative forecast as the risk score.",
        "- Small GRU (recurrent neural network): trains a small PyTorch gated recurrent unit "
        "network per fold on the training rows using the last 2 hours of CGM readings on a "
        "15-minute grid plus carbohydrates and insulin recorded at or before the forecast time, "
        "with early stopping on a person-grouped validation split.",
        "- State-update filter for the 60-minute glucose forecast: the twin's Parkes endpoint "
        "starts from the ensemble state-update filter using readings and inputs up to the "
        "forecast start and takes the forecast median; the trend-matched version 3.1 twin "
        "forecast is reported alongside it so the effect of the filter is visible.",
        "",
        "Alert thresholds were chosen solely on each fold's training rows to give at most 0.5 "
        "false alerts per patient per day on those training rows. All 95% confidence intervals "
        "come from 2,000 person-level bootstrap resamples.",
        "",
        "## Event definitions and rules",
        "",
        "- Level 1 low blood sugar is a run of 15 minutes or more below 70 mg/dL. At least 60 "
        "level 1 events are required; below 60 events, G2 is not testable.",
        "- Level 2 low blood sugar is a run of 15 minutes or more below 54 mg/dL, derived from the "
        "CGM values when a table holds only a point flag. Single readings below 54 mg/dL do not "
        "count. When fewer than 30 level 2 events occur, G2 is decided on level 1 sensitivity and "
        "Parkes zone A only, and the level 2 numbers are reported as descriptive with no claim.",
        "",
        "## Results on real open data (exploratory)",
        "",
        f"The held-out days contain {res['level1_events']} level 1 events, "
        f"{res['level2_events']} level 2 events and {res['parkes_pairs']} 60-minute forecast "
        f"points across {res['persons']} people. The level 2 endpoint is "
        f"{'decisive' if res['level2_decisive'] else 'descriptive only (fewer than 30 events)'}.",
        "",
        "| Endpoint (real open data) | Twin | Best comparator | Gain (95% interval) | Decision |",
        "|---|---|---|---|---|",
    ]
    endpoint_rows = [
        ("Level 1 event sensitivity at 0.5 false alerts per patient per day", l1),
        ("Level 2 event sensitivity at 0.5 false alerts per patient per day", l2),
        ("Parkes zone A share at 60 minutes", pk),
    ]
    pk_unfiltered = res["endpoints"].get("parkes_zone_a_without_filter")
    if pk_unfiltered is not None:
        endpoint_rows.append(("Twin without the state filter (version 3.1)", pk_unfiltered))
    for title, ep in endpoint_rows:
        best = ep["best_comparator"]
        twin_val = (
            f"{ep['shares']['twin']:.1%}" if ep["shares"]["twin"] is not None else "not available"
        )
        best_val = (
            f"{MODEL_LABELS[best]} ({ep['shares'][best]:.1%})"
            if best is not None and ep["shares"].get(best) is not None
            else "not available"
        )
        gain_val = (
            f"{ep['gain_over_best']:+.1%} ({_fmt_ci(ep['gain_ci_95'], percent=True)})"
            if ep["gain_over_best"] is not None
            else "not available"
        )
        decision = (
            ep["status"] if ep["status"] != "decisive" else ("pass" if ep["passed"] else "fail")
        )
        lines.append(f"| {title} | {twin_val} | {best_val} | {gain_val} | {decision} |")

    lines += [
        "",
        "### AUPRC on real open data (exploratory)",
        "",
        "| Model (real open data) | Level 1 AUPRC (95% interval) | Level 2 AUPRC (95% interval) |",
        "|---|---|---|",
    ]
    for model_name in EVENT_MODELS:
        r1 = auprc.get("level1", {}).get(model_name, {})
        r2 = auprc.get("level2", {}).get(model_name, {})
        s1 = (
            f"{r1['estimate']:.3f} ({_fmt_ci(r1.get('ci_95'))})"
            if r1.get("estimate") is not None
            else "not available"
        )
        s2 = (
            f"{r2['estimate']:.3f} ({_fmt_ci(r2.get('ci_95'))})"
            if r2.get("estimate") is not None
            else "not available"
        )
        lines.append(f"| {MODEL_LABELS[model_name]} | {s1} | {s2} |")
    lines.append("")
    return "\n".join(lines)


def run(write: bool = True, out_dir: Path = REPORTS_DIR / "research") -> dict:
    """Run G2 on real open data and optionally write reports/research/g2.json and g2.md."""
    real = pd.read_parquet(FEATURE_DIR / "e1_real.parquet")
    datas = load_all()
    twins = load_twins()
    payload = evaluate_real_g2(real, datas, twins)
    if write:
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "g2.json").write_text(json.dumps(payload, indent=1), encoding="utf-8")
        (out_dir / "g2.md").write_text(render_report_markdown(payload), encoding="utf-8")
    return payload
