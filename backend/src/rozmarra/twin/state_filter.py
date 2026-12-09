"""Ensemble Kalman filter over the twin state (G, X, I) for one patient.

Instead of resetting X and I with a steady-state assumption at every forecast start, the
filter integrates an ensemble of parameter draws forward between CGM readings using only
the inputs recorded up to that time, and updates (G, X, I) at each reading using the CGM
sensor error model from simulate.py.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass

import numpy as np

from rozmarra.twin.medicines import Dose, Meal
from rozmarra.twin.model import (
    G_FLOOR,
    Forcing,
    Parameters,
    calibrate_production,
    steady_start,
)
from rozmarra.twin.simulate import (
    BAND_SAMPLES,
    PROCESS_NOISE_SD_MG_DL,
    PROCESS_NOISE_TAU_MIN,
    SENSOR_BIAS_SD,
    SENSOR_NOISE_SD_MG_DL,
    TwinProfile,
    add_noise,
    build_forcing,
    morning_inputs,
    percentile_band,
)
from rozmarra.twin.solver import integrate

DEFAULT_ENSEMBLE_SIZE = BAND_SAMPLES
DEFAULT_SEED = 2026
# Diffusion scale matching the Ornstein-Uhlenbeck process noise of simulate.py.
PROCESS_NOISE_G_PER_SQRT_MIN = PROCESS_NOISE_SD_MG_DL * float(np.sqrt(2.0 / PROCESS_NOISE_TAU_MIN))
PROCESS_NOISE_X_PER_SQRT_MIN = 3e-4
PROCESS_NOISE_I_PER_SQRT_MIN = 0.4
INITIAL_X_SD = 1e-3
INITIAL_I_SD = 1.0


@dataclass
class EnsembleState:
    """Filtered ensemble state and causal past inputs at a forecast start minute."""

    minute: int
    G: np.ndarray
    X: np.ndarray
    I: np.ndarray
    parameters: Parameters
    meals: tuple[Meal, ...]
    doses: tuple[Dose, ...]
    body_weight: float
    cyp_factor: float = 1.0
    kidney_factor: float = 1.0
    mets_at_start: float = 1.0
    before_start_min: float = 600.0


@dataclass
class FilterResult:
    """Filtered ensemble trajectories across observations and the final start state."""

    minutes: np.ndarray
    G: np.ndarray
    X: np.ndarray
    I: np.ndarray
    state: EnsembleState

    @property
    def g_mean(self) -> np.ndarray:
        return self.G.mean(axis=0)

    @property
    def g_median(self) -> np.ndarray:
        return np.median(self.G, axis=0)

    @property
    def x_mean(self) -> np.ndarray:
        return self.X.mean(axis=0)

    @property
    def i_mean(self) -> np.ndarray:
        return self.I.mean(axis=0)


@dataclass
class FilterForecast:
    """Forecast percentiles from a filtered ensemble, one value per minute from 0 to horizon."""

    p10: np.ndarray
    p50: np.ndarray
    p90: np.ndarray
    curves: np.ndarray | None = None


def _measurement_variance(glucose: float) -> float:
    sensor_sd = 0.5 * (SENSOR_NOISE_SD_MG_DL[0] + SENSOR_NOISE_SD_MG_DL[1])
    bias_sd = SENSOR_BIAS_SD * max(glucose, G_FLOOR)
    return sensor_sd**2 + bias_sd**2


def _clamp_states(
    G: np.ndarray, X: np.ndarray, I: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    # Keep G at or above the solver floor and clamp X and I to be non-negative: plasma insulin
    # cannot be negative, and keeping X >= 0 stops linear Kalman updates or noise from producing
    # unphysical negative insulin-mediated glucose uptake.
    return np.maximum(G, G_FLOOR), np.maximum(X, 0.0), np.maximum(I, 0.0)


def _slice_forcing(forcing: Forcing, start: int, stop: int) -> Forcing:
    return Forcing(*(getattr(forcing, name)[..., start:stop] for name in Forcing.FIELDS))


def _predict_step(
    G: np.ndarray,
    X: np.ndarray,
    I: np.ndarray,
    parameters: Parameters,
    forcing: Forcing,
    start_idx: int,
    stop_idx: int,
    rng: np.random.Generator,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    if stop_idx <= start_idx:
        return G, X, I
    traj = integrate(G, X, I, parameters, _slice_forcing(forcing, start_idx, stop_idx))
    root_dt = np.sqrt(stop_idx - start_idx)
    size = len(G)
    G_next = traj.G[:, -1] + rng.normal(0.0, PROCESS_NOISE_G_PER_SQRT_MIN * root_dt, size)
    X_next = traj.X[:, -1] + rng.normal(0.0, PROCESS_NOISE_X_PER_SQRT_MIN * root_dt, size)
    I_next = traj.I[:, -1] + rng.normal(0.0, PROCESS_NOISE_I_PER_SQRT_MIN * root_dt, size)
    return _clamp_states(G_next, X_next, I_next)


def _update_step(
    G: np.ndarray,
    X: np.ndarray,
    I: np.ndarray,
    observation: float,
    rng: np.random.Generator,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    states = np.column_stack([G, X, I])
    anomalies = states - states.mean(axis=0)
    g_anom = anomalies[:, 0]
    r_var = _measurement_variance(float(G.mean()))
    denom = float(np.dot(g_anom, g_anom)) + (len(G) - 1) * r_var
    if denom <= 0.0:
        return _clamp_states(G, X, I)
    gain = (anomalies.T @ g_anom) / denom
    # Centering perturbed observations preserves the posterior covariance without drifting the mean.
    eps = rng.normal(0.0, np.sqrt(r_var), size=len(G))
    eps -= eps.mean()
    innovations = (observation + eps) - G
    updated = states + innovations[:, None] * gain[None, :]
    return _clamp_states(updated[:, 0], updated[:, 1], updated[:, 2])


def run_filter(
    profile: TwinProfile,
    cgm_minutes: Sequence[int] | np.ndarray,
    cgm_values: Sequence[float] | np.ndarray,
    meals: Iterable[Meal] = (),
    doses: Iterable[Dose] = (),
    start_minute: int | None = None,
    mets: np.ndarray | None = None,
    ensemble_size: int = DEFAULT_ENSEMBLE_SIZE,
    seed: int = DEFAULT_SEED,
    morning_minute: int | None = None,
    before_start_min: float = 600.0,
) -> FilterResult:
    """Filter a patient's twin state using only readings and inputs up to start_minute."""
    if ensemble_size < 2:
        raise ValueError("The ensemble size must be at least 2.")

    raw_minutes = np.asarray(cgm_minutes, dtype=int)
    raw_values = np.asarray(cgm_values, dtype=float)
    if raw_minutes.shape != raw_values.shape:
        raise ValueError("The CGM minutes and values must have the same length.")

    if start_minute is None:
        start_minute = int(raw_minutes.max()) if len(raw_minutes) else 0
    else:
        start_minute = int(start_minute)

    valid = (raw_minutes <= start_minute) & np.isfinite(raw_values)
    obs_minutes = raw_minutes[valid]
    obs_values = raw_values[valid]
    if len(obs_minutes) > 1:
        order = np.argsort(obs_minutes, kind="stable")
        obs_minutes = obs_minutes[order]
        obs_values = obs_values[order]

    past_meals = tuple(
        sorted((m for m in meals if m.minute <= start_minute), key=lambda m: m.minute)
    )
    past_doses = tuple(
        sorted((d for d in doses if d.minute <= start_minute), key=lambda d: d.minute)
    )

    rng = np.random.default_rng(seed)
    param_draws = profile.sample(ensemble_size, rng, resample_out_of_bounds=True)
    parameters = profile.parameters(param_draws)

    origin = min(0, int(obs_minutes[0])) if len(obs_minutes) else 0
    timeline_len = start_minute - origin + 1

    mets_arr = np.ones(timeline_len, dtype=float)
    mets_at_start = 1.0
    if mets is not None:
        mets_seq = np.asarray(mets, dtype=float)
        copy_end = min(len(mets_seq), start_minute + 1)
        if copy_end > 0:
            mets_arr[-origin : -origin + copy_end] = mets_seq[:copy_end]
        if 0 <= start_minute < len(mets_seq):
            mets_at_start = float(mets_seq[start_minute])

    shifted_meals = [Meal(m.minute - origin, m.carbs_g, m.category) for m in past_meals]
    shifted_doses = [Dose(d.minute - origin, d.name, d.amount) for d in past_doses]
    forcing = build_forcing(
        shifted_meals,
        shifted_doses,
        timeline_len,
        profile.body_weight,
        profile.cyp_factor,
        mets_arr,
        parameters.k_abs_factor,
        parameters.meal_factor,
        before_start_min=max(before_start_min + origin, 0.0),
        kidney_factor=profile.kidney_factor,
    )

    morning_idx = (
        -origin
        if morning_minute is None
        else int(np.clip(morning_minute - origin, 0, timeline_len - 1))
    )
    parameters = calibrate_production(parameters, morning_inputs(forcing, morning_idx))

    n_obs = len(obs_minutes)
    hist_g = np.empty((ensemble_size, n_obs), dtype=float)
    hist_x = np.empty((ensemble_size, n_obs), dtype=float)
    hist_i = np.empty((ensemble_size, n_obs), dtype=float)

    if n_obs == 0:
        G, X, I = steady_start(parameters, forcing.column(0))
        G = G + rng.normal(0.0, np.sqrt(_measurement_variance(float(profile.G_b))), ensemble_size)
        X = X + rng.normal(0.0, INITIAL_X_SD, ensemble_size)
        I = I + rng.normal(0.0, INITIAL_I_SD, ensemble_size)
        G, X, I = _clamp_states(G, X, I)
        G, X, I = _predict_step(G, X, I, parameters, forcing, 0, start_minute - origin, rng)
    else:
        first_idx = int(obs_minutes[0]) - origin
        _, X_init, I_init = steady_start(parameters, forcing.column(first_idx))
        first_obs = float(obs_values[0])
        G = first_obs + rng.normal(0.0, np.sqrt(_measurement_variance(first_obs)), ensemble_size)
        X = X_init + rng.normal(0.0, INITIAL_X_SD, ensemble_size)
        I = I_init + rng.normal(0.0, INITIAL_I_SD, ensemble_size)
        G, X, I = _clamp_states(G, X, I)
        hist_g[:, 0], hist_x[:, 0], hist_i[:, 0] = G, X, I

        curr_idx = first_idx
        for k in range(1, n_obs):
            next_idx = int(obs_minutes[k]) - origin
            G, X, I = _predict_step(G, X, I, parameters, forcing, curr_idx, next_idx, rng)
            G, X, I = _update_step(G, X, I, float(obs_values[k]), rng)
            hist_g[:, k], hist_x[:, k], hist_i[:, k] = G, X, I
            curr_idx = next_idx

        end_idx = start_minute - origin
        if curr_idx < end_idx:
            G, X, I = _predict_step(G, X, I, parameters, forcing, curr_idx, end_idx, rng)

    state = EnsembleState(
        minute=start_minute,
        G=G,
        X=X,
        I=I,
        parameters=parameters,
        meals=past_meals,
        doses=past_doses,
        body_weight=profile.body_weight,
        cyp_factor=profile.cyp_factor,
        kidney_factor=profile.kidney_factor,
        mets_at_start=mets_at_start,
        before_start_min=before_start_min,
    )
    return FilterResult(minutes=obs_minutes, G=hist_g, X=hist_x, I=hist_i, state=state)


def filtered_start(
    profile: TwinProfile,
    cgm_minutes: Sequence[int] | np.ndarray,
    cgm_values: Sequence[float] | np.ndarray,
    meals: Iterable[Meal] = (),
    doses: Iterable[Dose] = (),
    start_minute: int | None = None,
    mets: np.ndarray | None = None,
    ensemble_size: int = DEFAULT_ENSEMBLE_SIZE,
    seed: int = DEFAULT_SEED,
    morning_minute: int | None = None,
    before_start_min: float = 600.0,
) -> EnsembleState:
    """Return the filtered ensemble state at start_minute using only past readings and inputs."""
    return run_filter(
        profile=profile,
        cgm_minutes=cgm_minutes,
        cgm_values=cgm_values,
        meals=meals,
        doses=doses,
        start_minute=start_minute,
        mets=mets,
        ensemble_size=ensemble_size,
        seed=seed,
        morning_minute=morning_minute,
        before_start_min=before_start_min,
    ).state


def forecast_from_filter(
    state: EnsembleState,
    horizon_min: int,
    include_noise: bool = False,
    seed: int = DEFAULT_SEED,
    keep_curves: bool = False,
) -> FilterForecast:
    """Run a forecast from the filtered ensemble using only inputs known at state.minute."""
    if horizon_min < 0:
        raise ValueError("The forecast horizon cannot be negative.")

    if horizon_min == 0:
        curves = state.G[:, None].copy()
    else:
        shifted_meals = [Meal(m.minute - state.minute, m.carbs_g, m.category) for m in state.meals]
        shifted_doses = [Dose(d.minute - state.minute, d.name, d.amount) for d in state.doses]
        mets = np.ones(horizon_min, dtype=float)
        mets[0] = state.mets_at_start
        forcing = build_forcing(
            shifted_meals,
            shifted_doses,
            horizon_min,
            state.body_weight,
            state.cyp_factor,
            mets,
            state.parameters.k_abs_factor,
            state.parameters.meal_factor,
            before_start_min=state.before_start_min + state.minute,
            kidney_factor=state.kidney_factor,
        )
        curves = integrate(state.G, state.X, state.I, state.parameters, forcing).G

    if include_noise:
        curves = add_noise(curves, np.random.default_rng(seed))

    band = percentile_band(curves)
    return FilterForecast(
        p10=band[10],
        p50=band[50],
        p90=band[90],
        curves=curves if keep_curves else None,
    )
