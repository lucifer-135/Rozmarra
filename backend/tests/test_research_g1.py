from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from rozmarra.data.harmonise import REAL_OPEN
from rozmarra.fasting.meals import FoodCategory
from rozmarra.research import g1
from rozmarra.synth.split import fold_of
from rozmarra.twin import model
from rozmarra.twin.fit import PatientData, fit_patient, twin_simulator
from rozmarra.twin.medicines import Dose, Meal


def _synthetic_days(
    n_people: int,
    days_per_person: int,
    *,
    twin_half_width: float = 15.0,
    arx_half_width: float = 25.0,
    emp_half_width: float = 40.0,
    miss_fraction: float = 0.2,
    miss_offset: float = 25.0,
    low_fraction: float = 0.0,
) -> pd.DataFrame:
    """Build a synthetic table of held-out days for testing g1_result."""
    rows = []
    total = n_people * days_per_person
    n_miss = int(round(miss_fraction * total))
    n_low = int(round(low_fraction * total))
    idx = 0
    for p in range(n_people):
        person = f"P-{p:03d}"
        for d in range(days_per_person):
            centre = 65.0 if idx < n_low else 100.0
            is_miss = idx >= (total - n_miss)
            lowest = centre - twin_half_width - miss_offset if is_miss else centre
            rows.append(
                {
                    "person": person,
                    "day": d,
                    "lowest_mg_dl": lowest,
                    "twin_p10": centre - twin_half_width,
                    "twin_p90": centre + twin_half_width,
                    "arx_p10": centre - arx_half_width,
                    "arx_p90": centre + arx_half_width,
                    "empirical_p10": centre - emp_half_width,
                    "empirical_p90": centre + emp_half_width,
                }
            )
            idx += 1
    return pd.DataFrame(rows)


def test_interval_score_matches_gneiting_and_raftery():
    # For an 80% interval (alpha = 0.2), the miss penalty factor is 2 / alpha = 10.
    lower = np.array([80.0, 80.0, 80.0])
    upper = np.array([120.0, 120.0, 120.0])
    observed = np.array([100.0, 75.0, 130.0])
    scores = g1.interval_score(lower, upper, observed)
    assert scores == pytest.approx([40.0, 40.0 + 10.0 * 5.0, 40.0 + 10.0 * 10.0])


def test_g1_result_passes_when_all_criteria_hold():
    # 65 people x 5 days = 325 days; 80% coverage (20% miss, distributed evenly across people).
    rows = []
    for p in range(65):
        person = f"P-{p:03d}"
        for d in range(5):
            centre = 65.0 if (p < 10 and d == 0) else 100.0
            # Miss on the 5th day of each person -> exact 80% coverage across every person.
            lowest = centre - 20.0 if d == 4 else centre
            rows.append(
                {
                    "person": person,
                    "day": d,
                    "lowest_mg_dl": lowest,
                    "twin_p10": centre - 15.0,
                    "twin_p90": centre + 15.0,
                    "arx_p10": centre - 25.0,
                    "arx_p90": centre + 25.0,
                    "empirical_p10": centre - 45.0,
                    "empirical_p90": centre + 45.0,
                }
            )
    result = g1.g1_result(pd.DataFrame(rows))
    assert result["status"] == "pass"
    assert result["held_out_days"] == 325
    assert result["people"] == 65
    assert result["coverage"] == pytest.approx(0.8)
    assert result["median_width_mg_dl"] == pytest.approx(30.0)
    assert result["arx_median_width_mg_dl"] == pytest.approx(50.0)
    assert result["interval_score_gain_ci_95"][0] > 0.0
    assert result["low_reading_days"]["count"] == 10
    assert result["low_reading_days"]["coverage"] == pytest.approx(1.0)


def test_g1_result_fails_when_coverage_or_width_or_gain_fails():
    # Too wide (> 50 mg/dL) and wider than ARX, plus negative interval-score gain.
    wide = _synthetic_days(
        65,
        5,
        twin_half_width=35.0,
        arx_half_width=20.0,
        emp_half_width=20.0,
        miss_fraction=0.2,
    )
    assert g1.g1_result(wide)["status"] == "fail"

    # Good width and gain, but coverage too low (50%).
    low_cov = _synthetic_days(
        65,
        5,
        twin_half_width=15.0,
        arx_half_width=25.0,
        emp_half_width=45.0,
        miss_fraction=0.5,
    )
    assert g1.g1_result(low_cov)["status"] == "fail"


def test_g1_result_is_not_testable_below_minimum_days_or_people():
    few_days = _synthetic_days(65, 3)  # 195 days < 250
    assert g1.g1_result(few_days)["status"] == "not testable"

    few_people = _synthetic_days(50, 6)  # 300 days, 50 people < 60
    assert g1.g1_result(few_people)["status"] == "not testable"


def test_draws_succeed_when_several_means_sit_on_their_bounds():
    names = ["S_G", "S_I", "beta", "gamma_su"]
    bounds = [next(p for p in model.FITTED if p.name == n) for n in names]
    # Fitted values often sit on a bound, so whole-vector rejection almost never succeeds here.
    log_mean = [float(np.log(p.low)) for p in bounds]
    corr = np.full((4, 4), -0.3) + np.eye(4) * 1.3
    log_cov = (corr * 0.5).tolist()
    draws = g1.sample_parameters(names, log_mean, log_cov, count=500, rng=np.random.default_rng(7))

    for name, p in zip(names, bounds, strict=True):
        assert len(draws[name]) == 500
        assert np.all((draws[name] >= p.low) & (draws[name] <= p.high))
        assert not np.any(np.isclose(draws[name], p.low, rtol=0.0, atol=1e-12))


def test_a_mean_on_its_bound_gives_a_half_normal_draw():
    p = next(p for p in model.FITTED if p.name == "S_G")
    low, sd = float(np.log(p.low)), 0.2
    # Force the Gibbs step by asking for draws when rejection is switched off.
    draws = g1.sample_parameters(
        ["S_G"], [low], [[sd**2]], count=5000, rng=np.random.default_rng(3), rejection_rounds=0
    )
    log_draws = np.log(draws["S_G"])
    assert np.mean(log_draws) == pytest.approx(low + sd * np.sqrt(2 / np.pi), abs=0.01)
    assert np.all(log_draws >= low)


def test_out_of_bounds_parameter_draws_are_redrawn_not_clipped():
    names = ["S_G", "S_I"]
    p_sg = next(p for p in model.FITTED if p.name == "S_G")
    p_si = next(p for p in model.FITTED if p.name == "S_I")
    # Place the mean near the upper bound of S_G with a wide covariance so many draws overshoot.
    log_mean = [float(np.log(p_sg.high * 0.98)), float(np.log(p_si.centre))]
    log_cov = [[1.5, 0.0], [0.0, 0.5]]
    rng = np.random.default_rng(123)
    draws = g1.sample_parameters(names, log_mean, log_cov, count=400, rng=rng)

    assert len(draws["S_G"]) == 400
    assert np.all((draws["S_G"] >= p_sg.low) & (draws["S_G"] <= p_sg.high))
    assert np.all((draws["S_I"] >= p_si.low) & (draws["S_I"] <= p_si.high))
    # Clipping would pile many draws onto the exact upper boundary; resampling leaves none there.
    assert not np.any(np.isclose(draws["S_G"], p_sg.high, rtol=0.0, atol=1e-12))


def test_fold_prior_centres_use_only_training_fold_twins():
    # Pick patient IDs that land in different folds.
    by_fold: dict[int, list[str]] = {}
    for i in range(100):
        pid = f"SH-{2000 + i}-0"
        by_fold.setdefault(fold_of(pid), []).append(pid)
    target_fold = 0
    test_pid = by_fold[target_fold][0]
    train_pids = [by_fold[f][0] for f in range(1, 5)]

    twins_base = [
        {"patient_id": pid, "fitted": {"S_G": 0.01 + 0.002 * k, "S_I": 2e-4}}
        for k, pid in enumerate(train_pids)
    ]
    twins_with_test_extreme = twins_base + [
        {"patient_id": test_pid, "fitted": {"S_G": 0.05, "S_I": 15e-4}}
    ]
    twins_with_test_low = twins_base + [
        {"patient_id": test_pid, "fitted": {"S_G": 0.003, "S_I": 0.2e-4}}
    ]

    c1 = g1.fold_prior_centres(twins_with_test_extreme, target_fold)
    c2 = g1.fold_prior_centres(twins_with_test_low, target_fold)
    assert c1 == c2
    assert c1["S_G"] == pytest.approx(np.median([0.01, 0.012, 0.014, 0.016]))


def _synthetic_patient(pid: str = "SH-2099-0") -> PatientData:
    start = pd.Timestamp("2022-01-01 00:00:00")
    total_days = 5
    minutes = total_days * 1440
    cgm_minute = np.arange(0, minutes, 15, dtype=int)
    # Smooth daily oscillation around 130 mg/dL.
    cgm_value = 130.0 + 25.0 * np.sin(2 * np.pi * cgm_minute / 1440.0)
    meals = [Meal(d * 1440 + 480, 50.0, FoodCategory.MIXED) for d in range(total_days)]
    doses = [Dose(d * 1440 + 450, "metformin", 500.0) for d in range(total_days)]
    return PatientData(
        patient_id=pid,
        dataset="ShanghaiT2DM",
        start=start,
        minutes=minutes,
        cgm_minute=cgm_minute,
        cgm_value=cgm_value,
        interval_min=15,
        meals=meals,
        doses=doses,
        mets=np.ones(minutes),
        body_weight=70.0,
        I_b=10.0,
        egfr=90.0,
        cr_factor=1.0,
        fasting_glucose=115.0,
        split_minute=3 * 1440,
        source=REAL_OPEN,
    )


def test_twin_arx_and_empirical_day_simulation_on_synthetic_patient(tmp_path):
    data = _synthetic_patient()
    fit_days = g1.calendar_days(data, held_out=False)
    held_days = g1.calendar_days(data, held_out=True)
    assert len(fit_days) == 3
    assert len(held_days) == 2

    emp_p10, emp_p90 = g1.empirical_band([data])
    assert emp_p10 <= emp_p90

    arx = g1.fit_arx([data])
    rng = np.random.default_rng(7)
    _, m_day, v_day = held_days[0]
    arx_p10, arx_p90 = g1.simulate_arx_day(arx, data, m_day, v_day, draws=200, rng=rng)
    assert arx_p10 <= arx_p90

    fit = fit_patient(data, max_evaluations=8)
    assert fit is not None
    draws = g1.sample_parameters(fit.fitted_names, fit.log_mean, fit.log_cov, 20, rng)
    twin_p10, twin_p90 = g1.simulate_twin_day(twin_simulator(data), data, m_day, v_day, draws, rng)
    assert twin_p10 <= twin_p90

    summary = g1.g1_result(_synthetic_days(65, 5), n_boot=50)
    md_path = tmp_path / "g1.md"
    g1.write_markdown(summary, md_path)
    text = md_path.read_text(encoding="utf-8")
    assert "exploratory" in text.lower()
    assert "mg/dL" in text


def test_refit_fold_priors_exclude_test_fold_patients():
    by_fold: dict[int, list[str]] = {}
    for i in range(60):
        pid = f"SH-{2000 + i}-0"
        by_fold.setdefault(fold_of(pid), []).append(pid)
    target_fold = 0
    test_pid = by_fold[target_fold][0]
    train_pids = [by_fold[f][0] for f in range(1, 5)]

    train_datas = [_synthetic_patient(pid) for pid in train_pids]
    test_normal = _synthetic_patient(test_pid)
    test_extreme = _synthetic_patient(test_pid)
    test_extreme = PatientData(
        **{
            **test_extreme.__dict__,
            "cgm_value": test_extreme.cgm_value * 1.8,
            "fasting_glucose": 220.0,
        }
    )

    priors_a = g1.refit_fold_priors([*train_datas, test_normal], workers=1, folds=[target_fold])
    priors_b = g1.refit_fold_priors([*train_datas, test_extreme], workers=1, folds=[target_fold])
    assert priors_a[target_fold] == priors_b[target_fold]

    # Verify the fold centres equal the medians of training patients fitted from model.FITTED.
    expected = model.prior_centres(
        [
            {"patient_id": d.patient_id, "fitted": fit.fitted}
            for d in train_datas
            if (fit := fit_patient(d, centres=model.CENTRES)) is not None
        ]
    )
    assert priors_a[target_fold] == expected


def test_g1_uses_filtered_start_with_prior_readings_and_note_describes_clean_priors():
    from rozmarra.twin.state_filter import filtered_start

    data = _synthetic_patient("SH-2099-0")
    fit = fit_patient(data, max_evaluations=8, centres=model.CENTRES)
    assert fit is not None

    held_days = g1.calendar_days(data, held_out=True)
    _, m_day, v_day = held_days[0]
    start = int(m_day[0])

    # Perturb readings on an earlier day (more than 60 minutes before the held-out day start).
    # Trend-matched start only uses the last 30 minutes, while the state filter carries earlier
    # readings into X and I at the day start.
    earlier_data = PatientData(
        **{
            **data.__dict__,
            "cgm_value": np.where(
                data.cgm_minute < start - 90, data.cgm_value + 70.0, data.cgm_value
            ),
        }
    )

    profile = g1.profile_from_fit(data, fit)
    state_base = filtered_start(
        profile,
        data.cgm_minute,
        data.cgm_value,
        data.meals,
        data.doses,
        start_minute=start,
        mets=data.mets,
        ensemble_size=40,
        seed=11,
    )
    state_earlier = filtered_start(
        profile,
        earlier_data.cgm_minute,
        earlier_data.cgm_value,
        earlier_data.meals,
        earlier_data.doses,
        start_minute=start,
        mets=earlier_data.mets,
        ensemble_size=40,
        seed=11,
    )
    assert not np.allclose(state_base.X, state_earlier.X)

    p10_a, p90_a = g1.simulate_filtered_twin_day(
        data, fit, m_day, v_day, draws=40, rng=np.random.default_rng(5), state=state_base
    )
    p10_b, p90_b = g1.simulate_filtered_twin_day(
        earlier_data,
        fit,
        m_day,
        v_day,
        draws=40,
        rng=np.random.default_rng(5),
        state=state_earlier,
    )
    assert (p10_a, p90_a) != (p10_b, p90_b)
    assert p10_a <= p90_a

    # Default draws in G1 must stay at least 1,000, and the note must not mention test-fold leakage.
    assert g1.DEFAULT_DRAWS >= 1000
    assert "test-fold information may remain" not in g1.G1_NOTE.lower()
    assert "no test-fold information" in g1.G1_NOTE.lower()
