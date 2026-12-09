from __future__ import annotations

import numpy as np
import pytest
from scipy.signal import lfilter

from rozmarra.fasting.meals import FoodCategory
from rozmarra.twin.medicines import Dose, Meal
from rozmarra.twin.model import CENTRES, FITTED_NAMES, G_FLOOR, calibrate_production, steady_start
from rozmarra.twin.simulate import (
    CGM_RANGE_MG_DL,
    SENSOR_CORRELATION_5_MIN,
    SENSOR_NOISE_SD_MG_DL,
    TwinProfile,
    build_forcing,
    morning_inputs,
)
from rozmarra.twin.solver import integrate
from rozmarra.twin.state_filter import (
    filtered_start,
    forecast_from_filter,
    run_filter,
)


def _simulate_patient(
    profile: TwinProfile,
    meals: list[Meal],
    doses: list[Dose],
    minutes: int,
    seed: int = 101,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    params = profile.parameters(
        {n: np.array([float(np.exp(profile.log_mean[i]))]) for i, n in enumerate(profile.names)}
    )
    forcing = build_forcing(
        meals,
        doses,
        minutes,
        profile.body_weight,
        profile.cyp_factor,
        k_abs_factor=params.k_abs_factor,
        meal_factor=params.meal_factor,
        kidney_factor=profile.kidney_factor,
    )
    params = calibrate_production(params, morning_inputs(forcing, 0))
    true_g = integrate(*steady_start(params, forcing.column(0)), params, forcing).G[0]

    cgm_minutes = np.arange(0, minutes + 1, 5)
    rng = np.random.default_rng(seed)
    phi = SENSOR_CORRELATION_5_MIN
    sd = float(np.mean(SENSOR_NOISE_SD_MG_DL))
    shocks = rng.normal(0.0, np.sqrt(1.0 - phi**2), len(cgm_minutes))
    start = rng.normal(0.0, 1.0, 1)
    correlated, _ = lfilter([1.0], [1.0, -phi], shocks, zi=phi * start)
    noisy_cgm = np.clip(true_g[cgm_minutes] + sd * correlated, *CGM_RANGE_MG_DL)
    return true_g, cgm_minutes, noisy_cgm


def _known_profile(*, uncertain: bool = False) -> TwinProfile:
    base = TwinProfile.population(G_b=130.0, I_b=10.0, body_weight=70.0, egfr=90.0)
    if uncertain:
        return base
    return base.with_parameters({n: CENTRES[n] for n in FITTED_NAMES})


def test_filtered_glucose_tracks_true_glucose_more_closely_than_noisy_readings():
    profile = _known_profile(uncertain=False)
    meals = [
        Meal(120, 55, FoodCategory.MIXED),
        Meal(420, 70, FoodCategory.MIXED),
    ]
    doses = [Dose(60, "metformin", 500)]
    true_g, cgm_minutes, noisy_cgm = _simulate_patient(profile, meals, doses, minutes=720, seed=7)

    result = run_filter(profile, cgm_minutes, noisy_cgm, meals, doses, start_minute=720, seed=2026)

    raw_rmse = float(np.sqrt(np.mean((noisy_cgm - true_g[cgm_minutes]) ** 2)))
    filtered_rmse = float(np.sqrt(np.mean((result.g_mean - true_g[cgm_minutes]) ** 2)))
    assert filtered_rmse < raw_rmse


def test_insulin_state_moves_in_the_right_direction_after_a_meal():
    profile = _known_profile(uncertain=True)
    meals = [Meal(120, 60, FoodCategory.MIXED)]
    true_g, cgm_minutes, noisy_cgm = _simulate_patient(profile, meals, [], minutes=240, seed=11)

    before = filtered_start(profile, cgm_minutes, noisy_cgm, meals, [], start_minute=115, seed=2026)
    after = filtered_start(profile, cgm_minutes, noisy_cgm, meals, [], start_minute=180, seed=2026)
    after_unrecorded = filtered_start(
        profile, cgm_minutes, noisy_cgm, [], [], start_minute=180, seed=2026
    )

    assert after.I.mean() > before.I.mean() + 1.0
    assert after.X.mean() > before.X.mean()
    assert after_unrecorded.I.mean() > before.I.mean()


def test_state_stays_physically_valid_under_low_glucose():
    profile = TwinProfile.population(G_b=100.0, I_b=6.0, body_weight=65.0, egfr=90.0)
    doses = [
        Dose(30, "glimepiride", 4),
        Dose(60, "insulin_aspart", 10),
    ]
    cgm_minutes = np.arange(0, 301, 5)
    plunging_cgm = np.maximum(110.0 - 0.5 * cgm_minutes, 40.0)

    result = run_filter(profile, cgm_minutes, plunging_cgm, [], doses, start_minute=300, seed=2026)
    forecast = forecast_from_filter(result.state, horizon_min=120)

    assert np.all(result.G >= G_FLOOR)
    assert np.all(result.X >= 0.0)
    assert np.all(result.I >= 0.0)
    assert np.all(result.state.G >= G_FLOOR)
    assert np.all(result.state.X >= 0.0)
    assert np.all(result.state.I >= 0.0)
    assert np.all(forecast.p10 >= G_FLOOR)
    assert np.all(forecast.p10 <= forecast.p50 + 1e-12)
    assert np.all(forecast.p50 <= forecast.p90 + 1e-12)


def test_forecast_from_filter_uses_no_input_after_start():
    profile = _known_profile(uncertain=True)
    meals_before = [Meal(60, 50, FoodCategory.MIXED)]
    meals_with_future = [*meals_before, Meal(210, 90, FoodCategory.FAST_ABSORBING)]
    doses_before = [Dose(30, "metformin", 500)]
    doses_with_future = [*doses_before, Dose(220, "glimepiride", 2)]
    _, cgm_minutes, noisy_cgm = _simulate_patient(
        profile, meals_before, doses_before, minutes=300, seed=19
    )
    future_cgm_minutes = np.arange(0, 301, 5)
    future_cgm_values = np.concatenate([noisy_cgm[cgm_minutes <= 180], np.full(24, 350.0)])
    mets_before = np.ones(301)
    mets_with_future = np.ones(301)
    mets_with_future[181:] = 6.0

    state_before = filtered_start(
        profile,
        cgm_minutes[cgm_minutes <= 180],
        noisy_cgm[cgm_minutes <= 180],
        meals_before,
        doses_before,
        start_minute=180,
        mets=mets_before,
        seed=2026,
    )
    state_future = filtered_start(
        profile,
        future_cgm_minutes,
        future_cgm_values,
        meals_with_future,
        doses_with_future,
        start_minute=180,
        mets=mets_with_future,
        seed=2026,
    )

    forecast_before = forecast_from_filter(state_before, horizon_min=120, seed=2026)
    forecast_future = forecast_from_filter(state_future, horizon_min=120, seed=2026)

    assert forecast_before.p50.shape == (121,)
    np.testing.assert_array_equal(forecast_before.p10, forecast_future.p10)
    np.testing.assert_array_equal(forecast_before.p50, forecast_future.p50)
    np.testing.assert_array_equal(forecast_before.p90, forecast_future.p90)


def test_filter_and_forecast_are_reproducible_with_same_seed():
    profile = _known_profile(uncertain=True)
    meals = [Meal(90, 45, FoodCategory.MIXED)]
    _, cgm_minutes, noisy_cgm = _simulate_patient(profile, meals, [], minutes=240, seed=23)

    state_a = filtered_start(profile, cgm_minutes, noisy_cgm, meals, [], start_minute=240, seed=99)
    state_b = filtered_start(profile, cgm_minutes, noisy_cgm, meals, [], start_minute=240, seed=99)
    state_other = filtered_start(
        profile, cgm_minutes, noisy_cgm, meals, [], start_minute=240, seed=100
    )

    np.testing.assert_array_equal(state_a.G, state_b.G)
    np.testing.assert_array_equal(state_a.X, state_b.X)
    np.testing.assert_array_equal(state_a.I, state_b.I)
    assert not np.array_equal(state_a.G, state_other.G)

    forecast_a = forecast_from_filter(state_a, horizon_min=60, include_noise=True, seed=99)
    forecast_b = forecast_from_filter(state_b, horizon_min=60, include_noise=True, seed=99)
    np.testing.assert_array_equal(forecast_a.p10, forecast_b.p10)
    np.testing.assert_array_equal(forecast_a.p50, forecast_b.p50)
    np.testing.assert_array_equal(forecast_a.p90, forecast_b.p90)


def test_edge_cases_for_horizon_and_ensemble_size():
    profile = _known_profile(uncertain=False)
    with pytest.raises(ValueError, match="at least 2"):
        filtered_start(profile, [0, 5], [130.0, 132.0], ensemble_size=1)

    empty_state = filtered_start(profile, [], [], start_minute=30, ensemble_size=20, seed=5)
    assert empty_state.G.shape == (20,)
    assert np.all(empty_state.G >= G_FLOOR)

    zero_forecast = forecast_from_filter(empty_state, horizon_min=0)
    assert zero_forecast.p50.shape == (1,)

    with pytest.raises(ValueError, match="negative"):
        forecast_from_filter(empty_state, horizon_min=-10)
