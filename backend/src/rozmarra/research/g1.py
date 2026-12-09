"""Exploratory evaluation for test G1: is the twin's uncertainty band honest?

On held-out days of the open datasets (ShanghaiT2DM and CGMacros), this module measures how
often the day's lowest real CGM reading falls inside the twin's 10th to 90th percentile
band for the daily lowest value. Results on open data are exploratory, because the team has
already analysed those datasets.

Each held-out day starts from a filtered twin state at its first reading (using only
earlier readings and inputs), and is then simulated forward with the day's recorded meals and
doses, as a fasting plan would provide them. Parameter draws come from each patient's fitted
log-normal Laplace posterior (redrawn whenever a draw falls outside the parameter bounds),
and process noise plus CGM sensor error are added before taking the daily lowest value.
Population priors are refitted inside each person-grouped fold by fitting the training-fold
patients from the starting centres of model.FITTED and taking their parameter medians.
"""

from __future__ import annotations

import json
import zlib
from collections.abc import Iterable, Sequence
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.stats import truncnorm

from rozmarra.config import RANDOM_SEED, REPORTS_DIR
from rozmarra.data.harmonise import REAL_OPEN, refuse_restricted_export
from rozmarra.ml.evaluate import BOOTSTRAPS
from rozmarra.synth.split import FOLDS, fold_of, person_of
from rozmarra.twin import model
from rozmarra.twin.fit import (
    MIN_COMPLETENESS,
    PatientData,
    TwinFit,
    Windows,
    fit_patient,
    trend,
)
from rozmarra.twin.medicines import Dose, Meal, insulin_appearance, meal_appearance
from rozmarra.twin.model import prior_centres
from rozmarra.twin.report import load_all
from rozmarra.twin.simulate import CGM_RANGE_MG_DL, TwinProfile, add_noise, build_forcing
from rozmarra.twin.solver import integrate
from rozmarra.twin.state_filter import EnsembleState, filtered_start, run_filter

ALPHA = 0.2
MIN_DAYS = 250
MIN_PEOPLE = 60
COVERAGE_RANGE = (0.72, 0.88)
COVERAGE_CI_RANGE = (0.70, 0.90)
MAX_MEDIAN_WIDTH_MG_DL = 50.0
LOW_READING_MG_DL = 70.0
DEFAULT_DRAWS = 1000
MINUTES_PER_DAY = 1440
SIMULATION_CHUNK_SIZE = 250
REJECTION_ROUNDS = 50
GIBBS_BURN_IN = 100

_LOG_BOUNDS = {p.name: (float(np.log(p.low)), float(np.log(p.high))) for p in model.FITTED}


def interval_score(
    lower: np.ndarray | float,
    upper: np.ndarray | float,
    observed: np.ndarray | float,
    alpha: float = ALPHA,
) -> np.ndarray:
    """Interval score for a central (1 - alpha) prediction interval (Gneiting & Raftery, 2007)."""
    lo = np.asarray(lower, dtype=float)
    hi = np.asarray(upper, dtype=float)
    y = np.asarray(observed, dtype=float)
    penalty = (2.0 / alpha) * (np.maximum(lo - y, 0.0) + np.maximum(y - hi, 0.0))
    return (hi - lo) + penalty


def fold_prior_centres(twins: Iterable[dict], fold: int) -> dict[str, float]:
    """Compute prior centres using only training-fold twins outside the given test fold."""
    training_twins = [t for t in twins if fold_of(t["patient_id"]) != fold]
    return prior_centres(training_twins)


def _fit_starting_twin(data: PatientData) -> dict | None:
    fit = fit_patient(data, centres=model.CENTRES)
    if fit is None:
        return None
    return {"patient_id": fit.patient_id, "fitted": fit.fitted}


def refit_fold_priors(
    datas: Sequence[PatientData],
    workers: int = 1,
    folds: Iterable[int] = range(FOLDS),
) -> dict[int, dict[str, float]]:
    """Refit patients with the starting centres of model.FITTED and compute per-fold priors."""
    if workers > 1:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            fitted = list(pool.map(_fit_starting_twin, datas))
    else:
        fitted = [_fit_starting_twin(d) for d in datas]
    starting_twins = [t for t in fitted if t is not None]
    return {f: fold_prior_centres(starting_twins, f) for f in folds}


def sample_parameters(
    names: Sequence[str],
    log_mean: Sequence[float],
    log_cov: Sequence[Sequence[float]],
    count: int,
    rng: np.random.Generator,
    rejection_rounds: int = REJECTION_ROUNDS,
) -> dict[str, np.ndarray]:
    """Draw parameter sets in log space from the normal truncated to the bounds, never clipping.

    Whole-vector rejection is exact and fast when most of the mass lies inside the bounds.
    Many twins have fitted values on a bound, and then almost every whole vector has one
    coordinate outside, so the remaining draws come from a Gibbs sampler for the same truncated
    distribution.
    """
    mean = np.asarray(log_mean, dtype=float)
    cov = np.asarray(log_cov, dtype=float)
    low = np.array([_LOG_BOUNDS[n][0] for n in names], dtype=float)
    high = np.array([_LOG_BOUNDS[n][1] for n in names], dtype=float)
    if np.any(mean < low - 1e-9) or np.any(mean > high + 1e-9):
        raise ValueError("The log-space mean lies outside the parameter bounds.")

    accepted: list[np.ndarray] = []
    remaining = count
    for _ in range(rejection_rounds):
        if remaining <= 0:
            break
        candidates = rng.multivariate_normal(
            mean, cov, size=max(remaining, 64), check_valid="ignore", method="eigh"
        )
        inside = np.all((candidates >= low) & (candidates <= high), axis=1)
        take = candidates[inside][:remaining]
        if len(take):
            accepted.append(take)
            remaining -= len(take)
    if remaining > 0:
        accepted.append(_gibbs_truncated_normal(mean, cov, low, high, remaining, rng))

    draws = np.vstack(accepted)
    return {name: np.exp(draws[:, i]) for i, name in enumerate(names)}


def _gibbs_truncated_normal(
    mean: np.ndarray,
    cov: np.ndarray,
    low: np.ndarray,
    high: np.ndarray,
    count: int,
    rng: np.random.Generator,
) -> np.ndarray:
    """Independent Gibbs chains for a normal truncated to a box; one draw per chain."""
    d = len(mean)
    # A tiny ridge keeps the precision matrix finite when the Laplace covariance is singular.
    precision = np.linalg.inv(cov + np.eye(d) * 1e-10)
    x = np.tile(np.clip(mean, low, high), (count, 1))
    for _ in range(GIBBS_BURN_IN):
        for i in range(d):
            others = np.arange(d) != i
            conditional_sd = 1.0 / np.sqrt(precision[i, i])
            shift = (x[:, others] - mean[others]) @ precision[i, others] / precision[i, i]
            conditional_mean = mean[i] - shift
            a = (low[i] - conditional_mean) / conditional_sd
            b = (high[i] - conditional_mean) / conditional_sd
            x[:, i] = truncnorm.rvs(
                a, b, loc=conditional_mean, scale=conditional_sd, random_state=rng
            )
    return x


def calendar_days(
    data: PatientData, *, held_out: bool
) -> list[tuple[date, np.ndarray, np.ndarray]]:
    """Return complete calendar days as (date, cgm_minutes, cgm_values) tuples."""
    expected = MINUTES_PER_DAY / max(data.interval_min, 1)
    min_readings = MIN_COMPLETENESS * expected
    timestamps = data.start + pd.to_timedelta(data.cgm_minute, unit="min")
    dates = timestamps.date

    grouped: dict[date, list[int]] = {}
    for idx, day in enumerate(dates):
        grouped.setdefault(day, []).append(idx)

    days: list[tuple[date, np.ndarray, np.ndarray]] = []
    for day in sorted(grouped):
        day_start = data.minute_of(pd.Timestamp(day))
        day_end = day_start + MINUTES_PER_DAY
        if held_out and day_start < data.split_minute:
            continue
        if not held_out and day_end > data.split_minute:
            continue
        indices = np.array(grouped[day], dtype=int)
        if len(indices) < min_readings:
            continue
        days.append((day, data.cgm_minute[indices], data.cgm_value[indices]))
    return days


# --- ARX comparator --------------------------------------------------------------------------


@dataclass(frozen=True)
class ARXModel:
    interval_min: int
    lags: int
    coef: np.ndarray | None
    residuals: np.ndarray


def _slot_inputs(data: PatientData) -> tuple[dict[int, float], np.ndarray, np.ndarray]:
    dt = max(data.interval_min, 1)
    fit_mask = data.cgm_minute < data.split_minute
    buckets: dict[int, list[float]] = {}
    for minute, value in zip(data.cgm_minute[fit_mask], data.cgm_value[fit_mask], strict=True):
        slot = int(round(minute / dt))
        buckets.setdefault(slot, []).append(float(value))
    slots = {s: float(np.mean(vals)) for s, vals in buckets.items()}
    ra = meal_appearance(data.meals, data.minutes, data.body_weight)
    ri = insulin_appearance(data.doses, data.minutes)
    return slots, ra, ri


def _interval_mean(series: np.ndarray, start_min: int, end_min: int) -> float:
    lo = max(0, start_min)
    hi = min(len(series), end_min)
    return float(np.mean(series[lo:hi])) if hi > lo else 0.0


def fit_arx(person_datas: list[PatientData]) -> ARXModel:
    """Fit a per-person linear ARX model on fitting-day CGM, carbohydrate and insulin inputs."""
    dt = max(person_datas[0].interval_min, 1)
    lags = max(2, 30 // dt)
    rows_x: list[list[float]] = []
    rows_y: list[float] = []
    fallback_diffs: list[np.ndarray] = []

    for data in person_datas:
        slots, ra, ri = _slot_inputs(data)
        sorted_slots = sorted(slots)
        if len(sorted_slots) >= 2:
            vals = np.array([slots[s] for s in sorted_slots], dtype=float)
            consecutive = np.diff(sorted_slots) == 1
            if consecutive.any():
                fallback_diffs.append(np.diff(vals)[consecutive])
        for slot in sorted_slots:
            if not all((slot - k) in slots for k in range(1, lags + 1)):
                continue
            carb = _interval_mean(ra, (slot - 1) * dt, slot * dt)
            insulin = _interval_mean(ri, (slot - 1) * dt, slot * dt)
            rows_x.append([1.0, *(slots[slot - k] for k in range(1, lags + 1)), carb, insulin])
            rows_y.append(slots[slot])

    if len(rows_y) < lags + 5:
        resid = np.concatenate(fallback_diffs) if fallback_diffs else np.array([0.0])
        return ARXModel(interval_min=dt, lags=lags, coef=None, residuals=resid)

    x_mat = np.asarray(rows_x, dtype=float)
    y_vec = np.asarray(rows_y, dtype=float)
    coef, *_ = np.linalg.lstsq(x_mat, y_vec, rcond=None)
    residuals = y_vec - x_mat @ coef
    return ARXModel(interval_min=dt, lags=lags, coef=coef, residuals=residuals)


def simulate_arx_day(
    arx: ARXModel,
    data: PatientData,
    m_day: np.ndarray,
    v_day: np.ndarray,
    draws: int,
    rng: np.random.Generator,
) -> tuple[float, float]:
    """Simulate a held-out day with resampled ARX residuals and return its 10th to 90th band."""
    dt = arx.interval_min
    start = int(m_day[0])
    g0 = float(v_day[0])
    n_steps = max(0, int(round((m_day[-1] - start) / dt)))
    reading_steps = np.unique(np.clip(np.round((m_day - start) / dt).astype(int), 0, n_steps))

    ra = meal_appearance(data.meals, data.minutes, data.body_weight)
    ri = insulin_appearance(data.doses, data.minutes)

    trajectories = np.empty((draws, n_steps + 1), dtype=float)
    trajectories[:, 0] = g0
    history = np.full((draws, arx.lags), g0, dtype=float)

    for step in range(1, n_steps + 1):
        eps = rng.choice(arx.residuals, size=draws, replace=True)
        if arx.coef is None:
            g_next = history[:, 0] + eps
        else:
            t0 = start + (step - 1) * dt
            t1 = start + step * dt
            carb = _interval_mean(ra, t0, t1)
            insulin = _interval_mean(ri, t0, t1)
            g_next = (
                arx.coef[0]
                + history @ arx.coef[1 : 1 + arx.lags]
                + arx.coef[1 + arx.lags] * carb
                + arx.coef[2 + arx.lags] * insulin
                + eps
            )
        g_next = np.clip(g_next, *CGM_RANGE_MG_DL)
        trajectories[:, step] = g_next
        history = np.column_stack([g_next, history[:, :-1]])

    daily_mins = trajectories[:, reading_steps].min(axis=1)
    p10, p90 = np.percentile(daily_mins, [10, 90])
    return float(p10), float(p90)


# --- Twin and empirical day evaluation -------------------------------------------------------


def empirical_band(person_datas: list[PatientData]) -> tuple[float, float]:
    """The 10th to 90th percentile of the daily lowest reading on a person's fitting days."""
    daily_mins = [
        float(np.min(v_day))
        for data in person_datas
        for _, _, v_day in calendar_days(data, held_out=False)
    ]
    if daily_mins:
        p10, p90 = np.percentile(daily_mins, [10, 90])
        return float(p10), float(p90)
    fit_vals = np.concatenate(
        [d.cgm_value[d.cgm_minute < d.split_minute] for d in person_datas if len(d.cgm_value)]
    )
    p10, p90 = np.percentile(fit_vals, [10, 90])
    return float(p10), float(p90)


def profile_from_fit(data: PatientData, fit: TwinFit) -> TwinProfile:
    """Build the TwinProfile of a fitted patient for state filtering."""
    return TwinProfile(
        G_b=float(fit.G_b),
        I_b=float(fit.I_b),
        body_weight=float(fit.body_weight),
        egfr=float(fit.egfr),
        cr_factor=float(fit.cr_factor),
        cyp_factor=1.0,
        names=tuple(fit.fitted_names),
        log_mean=np.asarray(fit.log_mean, dtype=float),
        log_cov=np.asarray(fit.log_cov, dtype=float),
        source="fitted twin",
    )


def _slice_parameters(p: model.Parameters, lo: int, hi: int) -> model.Parameters:
    values = {}
    for name in (
        "G_b",
        "I_b",
        "body_weight",
        "renal_factor",
        "S_G",
        "S_I",
        "beta",
        "k_abs_factor",
        "meal_factor",
        "gamma_su",
        "cr_factor",
        "clearance_factor",
        "P0",
    ):
        arr = np.atleast_1d(getattr(p, name))
        values[name] = arr[lo:hi] if len(arr) > 1 else arr
    p0 = values.pop("P0")
    return model.Parameters(**values, k_hgp=p.k_hgp, a_f=p.a_f, P0=p0)


def _filtered_day_states(
    profile: TwinProfile,
    data: PatientData,
    starts: Sequence[int],
    draws: int,
    seed: int,
) -> dict[int, EnsembleState]:
    """Run the state filter once up to the last held-out day start and slice each day's state."""
    if not starts:
        return {}
    result = run_filter(
        profile=profile,
        cgm_minutes=data.cgm_minute,
        cgm_values=data.cgm_value,
        meals=data.meals,
        doses=data.doses,
        start_minute=max(starts),
        mets=data.mets,
        ensemble_size=draws,
        seed=seed,
    )
    index_by_minute = {int(m): idx for idx, m in enumerate(result.minutes)}
    states: dict[int, EnsembleState] = {}
    for start in starts:
        if start in index_by_minute:
            k = index_by_minute[start]
            mets_at_start = float(data.mets[start]) if 0 <= start < len(data.mets) else 1.0
            states[start] = EnsembleState(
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
            states[start] = filtered_start(
                profile=profile,
                cgm_minutes=data.cgm_minute,
                cgm_values=data.cgm_value,
                meals=data.meals,
                doses=data.doses,
                start_minute=start,
                mets=data.mets,
                ensemble_size=draws,
                seed=seed,
            )
    return states


def simulate_filtered_twin_day(
    data: PatientData,
    fit: TwinFit,
    m_day: np.ndarray,
    v_day: np.ndarray,
    draws: int,
    rng: np.random.Generator,
    *,
    state: EnsembleState | None = None,
    filter_seed: int | None = None,
) -> tuple[float, float]:
    """Simulate one held-out day from the filtered state with recorded meals and doses."""
    start = int(m_day[0])
    offsets = (m_day - start).astype(int)
    length = int(offsets[-1])
    if state is None:
        state = filtered_start(
            profile=profile_from_fit(data, fit),
            cgm_minutes=data.cgm_minute,
            cgm_values=data.cgm_value,
            meals=data.meals,
            doses=data.doses,
            start_minute=start,
            mets=data.mets,
            ensemble_size=draws,
            seed=filter_seed if filter_seed is not None else _person_seed(data.patient_id),
        )

    total = len(state.G)
    daily_mins = np.empty(total, dtype=float)
    shifted_meals = [
        Meal(m.minute - start, m.carbs_g, m.category)
        for m in data.meals
        if m.minute <= start + length
    ]
    shifted_doses = [
        Dose(d.minute - start, d.name, d.amount) for d in data.doses if d.minute <= start + length
    ]
    mets_day = np.ones(max(length, 0), dtype=float)
    if length > 0 and start < len(data.mets):
        src_start = max(0, start)
        src_stop = min(len(data.mets), start + length)
        dst_start = src_start - start
        mets_day[dst_start : dst_start + (src_stop - src_start)] = data.mets[src_start:src_stop]

    for lo in range(0, total, SIMULATION_CHUNK_SIZE):
        hi = min(lo + SIMULATION_CHUNK_SIZE, total)
        if length == 0:
            curves = state.G[lo:hi, None].copy()
        else:
            p_chunk = _slice_parameters(state.parameters, lo, hi)
            forcing = build_forcing(
                shifted_meals,
                shifted_doses,
                length,
                state.body_weight,
                state.cyp_factor,
                mets_day,
                p_chunk.k_abs_factor,
                p_chunk.meal_factor,
                before_start_min=state.before_start_min + start,
                kidney_factor=state.kidney_factor,
            )
            curves = integrate(state.G[lo:hi], state.X[lo:hi], state.I[lo:hi], p_chunk, forcing).G
        noisy = add_noise(curves, rng)
        daily_mins[lo:hi] = noisy[:, offsets].min(axis=1)

    p10, p90 = np.percentile(daily_mins, [10, 90])
    return float(p10), float(p90)


def simulate_twin_day(
    simulator,
    data: PatientData,
    m_day: np.ndarray,
    v_day: np.ndarray,
    param_draws: dict[str, np.ndarray],
    rng: np.random.Generator,
) -> tuple[float, float]:
    """Simulate one held-out day across parameter draws and add process and sensor noise."""
    start = int(m_day[0])
    tr = trend(data, start)
    g0 = float(v_day[0])
    slope = tr[1] if tr is not None else 0.0
    offsets = (m_day - start).astype(int)
    length = int(offsets[-1])
    windows = Windows(
        starts=np.array([start], dtype=int),
        g0=np.array([g0], dtype=float),
        slope=np.array([slope], dtype=float),
        offsets=offsets[None, :],
        values=v_day[None, :],
        mask=np.ones((1, len(offsets)), dtype=bool),
        length=length,
    )

    total = len(next(iter(param_draws.values())))
    daily_mins = np.empty(total, dtype=float)
    for lo in range(0, total, SIMULATION_CHUNK_SIZE):
        hi = min(lo + SIMULATION_CHUNK_SIZE, total)
        chunk = {k: v[lo:hi] for k, v in param_draws.items()}
        curves = simulator.run(chunk, windows)[:, 0, :]
        noisy = add_noise(curves, rng)
        daily_mins[lo:hi] = noisy[:, offsets].min(axis=1)

    p10, p90 = np.percentile(daily_mins, [10, 90])
    return float(p10), float(p90)


def _person_seed(person_id: str) -> int:
    return (RANDOM_SEED + zlib.crc32(person_id.encode("utf-8"))) % (2**32 - 1)


def _evaluate_person(job: tuple[str, list[PatientData], dict[str, float], int]) -> list[dict]:
    person_id, person_datas, centres, draws = job
    rng = np.random.default_rng(_person_seed(person_id))

    fitted_pairs = []
    for data in person_datas:
        fit = fit_patient(data, centres=centres)
        if fit is not None:
            fitted_pairs.append((data, fit))
    if not fitted_pairs:
        return []

    usable_datas = [d for d, _ in fitted_pairs]
    arx = fit_arx(usable_datas)
    emp_p10, emp_p90 = empirical_band(usable_datas)

    rows: list[dict] = []
    for data, fit in fitted_pairs:
        held_out = calendar_days(data, held_out=True)
        if not held_out:
            continue
        profile = profile_from_fit(data, fit)
        starts = [int(m_day[0]) for _, m_day, _ in held_out]
        states = _filtered_day_states(profile, data, starts, draws, _person_seed(data.patient_id))
        for day_date, m_day, v_day in held_out:
            twin_p10, twin_p90 = simulate_filtered_twin_day(
                data,
                fit,
                m_day,
                v_day,
                draws,
                rng,
                state=states[int(m_day[0])],
            )
            arx_p10, arx_p90 = simulate_arx_day(arx, data, m_day, v_day, draws, rng)
            rows.append(
                {
                    "person": person_id,
                    "patient_id": data.patient_id,
                    "dataset": data.dataset,
                    "date": day_date.isoformat(),
                    "lowest_mg_dl": float(np.min(v_day)),
                    "twin_p10": twin_p10,
                    "twin_p90": twin_p90,
                    "arx_p10": arx_p10,
                    "arx_p90": arx_p90,
                    "empirical_p10": emp_p10,
                    "empirical_p90": emp_p90,
                }
            )
    return rows


# --- Scoring and pass rules ------------------------------------------------------------------


def _ci95(values: list[float], digits: int = 4) -> list[float] | None:
    if not values:
        return None
    return [
        round(float(np.percentile(values, 2.5)), digits),
        round(float(np.percentile(values, 97.5)), digits),
    ]


def g1_result(
    days: pd.DataFrame,
    n_boot: int = BOOTSTRAPS,
    seed: int = RANDOM_SEED,
) -> dict:
    """Apply the G1 pass rules to a table of held-out days (one row per day)."""
    if days.empty:
        return {
            "status": "not testable",
            "held_out_days": 0,
            "people": 0,
            "minimum_days": MIN_DAYS,
            "minimum_people": MIN_PEOPLE,
        }

    persons = (
        days["person"].astype(str)
        if "person" in days.columns
        else days["patient_id"].astype(str).map(person_of)
    )
    lowest = days["lowest_mg_dl"].to_numpy(dtype=float)
    twin_p10 = days["twin_p10"].to_numpy(dtype=float)
    twin_p90 = days["twin_p90"].to_numpy(dtype=float)
    arx_p10 = days["arx_p10"].to_numpy(dtype=float)
    arx_p90 = days["arx_p90"].to_numpy(dtype=float)
    emp_p10 = days["empirical_p10"].to_numpy(dtype=float)
    emp_p90 = days["empirical_p90"].to_numpy(dtype=float)

    covered = (lowest >= twin_p10) & (lowest <= twin_p90)
    arx_covered = (lowest >= arx_p10) & (lowest <= arx_p90)
    emp_covered = (lowest >= emp_p10) & (lowest <= emp_p90)
    twin_width = twin_p90 - twin_p10
    arx_width = arx_p90 - arx_p10
    emp_width = emp_p90 - emp_p10

    twin_is = interval_score(twin_p10, twin_p90, lowest)
    arx_is = interval_score(arx_p10, arx_p90, lowest)
    emp_is = interval_score(emp_p10, emp_p90, lowest)
    is_gain = emp_is - twin_is

    low_mask = lowest < LOW_READING_MG_DL

    # Pre-group indices by person so person-level paired bootstrapping is fast and exact.
    groups = [
        idx.to_numpy() for idx in pd.Series(np.arange(len(days))).groupby(persons).groups.values()
    ]
    n_people = len(groups)
    rng = np.random.default_rng(seed)

    boot_cov: list[float] = []
    boot_width: list[float] = []
    boot_arx_width: list[float] = []
    boot_gain: list[float] = []
    boot_low_cov: list[float] = []

    for _ in range(n_boot):
        chosen = rng.choice(n_people, size=n_people, replace=True)
        index = np.concatenate([groups[c] for c in chosen])
        boot_cov.append(float(np.mean(covered[index])))
        boot_width.append(float(np.median(twin_width[index])))
        boot_arx_width.append(float(np.median(arx_width[index])))
        boot_gain.append(float(np.mean(is_gain[index])))
        sub_low = low_mask[index]
        if sub_low.any():
            boot_low_cov.append(float(np.mean(covered[index][sub_low])))

    coverage = float(np.mean(covered))
    cov_ci = _ci95(boot_cov, 4)
    median_width = float(np.median(twin_width))
    width_ci = _ci95(boot_width, 2)
    arx_median_width = float(np.median(arx_width))
    arx_width_ci = _ci95(boot_arx_width, 2)
    gain = float(np.mean(is_gain))
    gain_ci = _ci95(boot_gain, 3)
    low_cov = float(np.mean(covered[low_mask])) if low_mask.any() else None
    low_cov_ci = _ci95(boot_low_cov, 4) if len(boot_low_cov) >= n_boot * 0.5 else None

    n_days = int(len(days))
    testable = n_days >= MIN_DAYS and n_people >= MIN_PEOPLE
    checks = {
        "coverage_in_72_to_88": bool(COVERAGE_RANGE[0] <= coverage <= COVERAGE_RANGE[1]),
        "coverage_ci_in_70_to_90": bool(
            cov_ci is not None
            and COVERAGE_CI_RANGE[0] <= cov_ci[0]
            and cov_ci[1] <= COVERAGE_CI_RANGE[1]
        ),
        "median_width_at_most_50": bool(median_width <= MAX_MEDIAN_WIDTH_MG_DL),
        "median_width_no_wider_than_arx": bool(median_width <= arx_median_width),
        "interval_score_gain_lower_bound_above_zero": bool(
            gain_ci is not None and gain_ci[0] > 0.0
        ),
    }
    if not testable:
        status = "not testable"
    elif all(checks.values()):
        status = "pass"
    else:
        status = "fail"

    return {
        "status": status,
        "held_out_days": n_days,
        "people": n_people,
        "minimum_days": MIN_DAYS,
        "minimum_people": MIN_PEOPLE,
        "coverage": round(coverage, 4),
        "coverage_ci_95": cov_ci,
        "median_width_mg_dl": round(median_width, 2),
        "median_width_ci_95_mg_dl": width_ci,
        "arx_coverage": round(float(np.mean(arx_covered)), 4),
        "arx_median_width_mg_dl": round(arx_median_width, 2),
        "arx_median_width_ci_95_mg_dl": arx_width_ci,
        "empirical_coverage": round(float(np.mean(emp_covered)), 4),
        "empirical_median_width_mg_dl": round(float(np.median(emp_width)), 2),
        "interval_score": {
            "twin": round(float(np.mean(twin_is)), 2),
            "arx": round(float(np.mean(arx_is)), 2),
            "empirical": round(float(np.mean(emp_is)), 2),
        },
        "interval_score_gain": round(gain, 3),
        "interval_score_gain_ci_95": gain_ci,
        "low_reading_days": {
            "threshold_mg_dl": LOW_READING_MG_DL,
            "count": int(low_mask.sum()),
            "people": int(persons[low_mask].nunique()) if low_mask.any() else 0,
            "coverage": round(low_cov, 4) if low_cov is not None else None,
            "coverage_ci_95": low_cov_ci,
        },
        "checks": checks,
    }


def _share(value: float | None) -> str:
    return "not available" if value is None else f"{value:.1%}"


def _mg(value: float | None) -> str:
    return "not available" if value is None else f"{value:.1f} mg/dL"


def _interval(bounds: Sequence[float] | None, show) -> str:
    if not bounds or bounds[0] is None:
        return "not available"
    return f"{show(bounds[0])} to {show(bounds[1])}"


def write_markdown(summary: dict, path: Path) -> None:
    """Write a short plain-language report for G1."""
    low = summary.get("low_reading_days", {})
    scores = summary.get("interval_score", {})
    lines = [
        "# Exploratory test G1: twin uncertainty on open data",
        "",
        "These results come from the real open datasets (ShanghaiT2DM and CGMacros). "
        "Because the team has already analysed those datasets, all results here are exploratory.",
        "",
        f"Outcome: **{summary['status']}** ({summary['held_out_days']} held-out days from "
        f"{summary['people']} people; minimum required: {summary['minimum_days']} days from "
        f"{summary['minimum_people']} people).",
        "",
        "Each held-out day started from a filtered twin state at its first CGM reading using "
        "only earlier readings and inputs, and was simulated forward with the day's recorded meals "
        "and doses as a fasting plan would provide them, with "
        f"{summary.get('draws', DEFAULT_DRAWS)} parameter and noise draws per day. Population "
        "priors were refitted inside each person-grouped fold by fitting the training-fold "
        "patients from the starting centres of model.FITTED, so no test-fold information enters "
        "the priors.",
        "",
        "| Measure | Value | 95% confidence interval |",
        "|---|---|---|",
        "| Twin 10th to 90th percentile coverage | "
        f"{_share(summary.get('coverage'))} | {_interval(summary.get('coverage_ci_95'), _share)} |",
        f"| Twin median band width | {_mg(summary.get('median_width_mg_dl'))} | "
        f"{_interval(summary.get('median_width_ci_95_mg_dl'), _mg)} |",
        f"| ARX median band width | {_mg(summary.get('arx_median_width_mg_dl'))} | "
        f"{_interval(summary.get('arx_median_width_ci_95_mg_dl'), _mg)} |",
        f"| Empirical band median width | {_mg(summary.get('empirical_median_width_mg_dl'))} | "
        "not applicable |",
        "| Paired interval-score gain over the empirical band | "
        f"{_mg(summary.get('interval_score_gain'))} | "
        f"{_interval(summary.get('interval_score_gain_ci_95'), _mg)} |",
        f"| Coverage on days below {LOW_READING_MG_DL:g} mg/dL ({low.get('count', 0)} days) | "
        f"{_share(low.get('coverage'))} | {_interval(low.get('coverage_ci_95'), _share)} |",
        "",
        "Mean 80% interval scores, where lower is better: "
        f"twin {_mg(scores.get('twin'))}, ARX {_mg(scores.get('arx'))}, "
        f"empirical band {_mg(scores.get('empirical'))}.",
        "",
    ]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines), encoding="utf-8")


G1_NOTE = (
    "Exploratory analysis on open data (ShanghaiT2DM and CGMacros); the team has already "
    "analysed these datasets. Each held-out day starts from a filtered twin state at its first "
    "CGM reading using only earlier readings and inputs, and is simulated forward with the day's "
    "recorded meals and doses, as a fasting plan would provide them. For each person-grouped "
    "fold, the training-fold patients are refitted from the starting centres of model.FITTED, "
    "and their median parameters set that fold's prior centres, so no test-fold information "
    "enters the priors."
)


def run(workers: int = 6, draws: int = DEFAULT_DRAWS, write: bool = True) -> dict:
    """Run the exploratory G1 evaluation on the open datasets and optionally write reports."""
    if draws < 1000:
        raise ValueError("G1 requires at least 1,000 draws per day.")
    datas = load_all()
    refuse_restricted_export((d.source for d in datas), "the exploratory G1 evaluation")

    centres_by_fold = refit_fold_priors(datas, workers=workers)
    by_person: dict[str, list[PatientData]] = {}
    for data in datas:
        by_person.setdefault(person_of(data.patient_id), []).append(data)

    jobs = [
        (pid, p_datas, centres_by_fold[fold_of(pid)], draws)
        for pid, p_datas in sorted(by_person.items())
    ]

    if workers > 1:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            nested = list(pool.map(_evaluate_person, jobs))
    else:
        nested = [_evaluate_person(job) for job in jobs]

    rows = [row for person_rows in nested for row in person_rows]
    days_df = pd.DataFrame(rows)
    summary = g1_result(days_df)
    summary["created_on"] = date.today().isoformat()
    summary["source"] = REAL_OPEN
    summary["draws"] = draws
    summary["note"] = G1_NOTE

    if write:
        out = REPORTS_DIR / "research"
        out.mkdir(parents=True, exist_ok=True)
        (out / "g1.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
        write_markdown(summary, out / "g1.md")

    return summary
