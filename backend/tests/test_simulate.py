import time as clock
from dataclasses import replace
from datetime import time

import numpy as np
import pytest

from rozmarra.ehr.demo_patients import DEMO_FASTS, SUNITA
from rozmarra.fasting.templates import UsualDose, build_plan
from rozmarra.twin.model import FITTED
from rozmarra.twin.profiles import average_profile, profile_for_record
from rozmarra.twin.simulate import (
    CGM_RANGE_MG_DL,
    SULFONYLUREA_DOSE_MESSAGE,
    WARMUP_MIN,
    SulfonylureaDoseComparison,
    compare_plans,
    simulate_plan,
)

FAST = DEMO_FASTS[SUNITA.patient_id]
PLAN_A = build_plan(
    FAST.template_id, SUNITA.patient_id, FAST.date, SUNITA.city, SUNITA.usual_doses()
)
PROFILE = profile_for_record(SUNITA, FAST.date)
# A stand-in for the fitted twins: one twin with different parameters.
TWINS = [
    {
        "fitted": {
            "S_G": 0.01,
            "S_I": 4e-4,
            "beta": 0.01,
            "k_abs_factor": 0.8,
            "meal_factor": 0.55,
            "gamma_su": 1.0,
        }
    }
]


def plan_b():
    """Plan B: 1 mg of glimepiride with sargi, and dapagliflozin and metformin after the fast."""
    plan = PLAN_A.model_copy(deep=True)
    plan.plan_name = "Plan B: lower glimepiride dose with sargi"
    sargi = plan.meals[0].time
    breaking = plan.breaking_meal.time
    for dose in plan.medicines:
        if dose.name == "glimepiride" and dose.time.date() == FAST.date:
            dose.dose, dose.time = 1, sargi
        elif dose.name in {"dapagliflozin", "metformin"} and dose.time.date() == FAST.date:
            dose.time = max(dose.time, breaking)
    return plan


def test_the_simulation_covers_the_plan_window_with_an_ordered_band():
    result = simulate_plan(PLAN_A, PROFILE, SUNITA.usual_doses(), samples=50)
    assert result.start == PLAN_A.window_start.replace(second=0, microsecond=0)
    assert result.time_at(result.minutes) >= PLAN_A.window_end - np.timedelta64(1, "m")
    assert np.all(result.p10 <= result.p50 + 1e-9)
    assert np.all(result.p50 <= result.p90 + 1e-9)
    assert result.p90.max() - result.p10.min() > 0, "The band has a width."
    assert result.average is None


def test_one_fasting_day_with_an_uncertainty_band_runs_quickly():
    simulate_plan(PLAN_A, PROFILE, SUNITA.usual_doses(), samples=10)  # The first call warms up.
    start = clock.perf_counter()
    simulate_plan(
        PLAN_A, PROFILE, SUNITA.usual_doses(), samples=100, average=average_profile(PROFILE, TWINS)
    )
    elapsed = clock.perf_counter() - start
    # The target on a laptop is less than 1 second. The limit here allows slower test machines.
    assert elapsed < 2.0


def test_the_average_patient_curve_differs_from_the_patients_own_twin():
    result = simulate_plan(
        PLAN_A, PROFILE, SUNITA.usual_doses(), samples=20, average=average_profile(PROFILE, TWINS)
    )
    assert result.average is not None
    assert result.average.shape == result.point.shape
    assert np.abs(result.average - result.point).max() > 1


def test_plan_b_keeps_glucose_higher_during_the_fast_than_plan_a():
    def lowest_during_fast(plan):
        result = simulate_plan(plan, PROFILE, SUNITA.usual_doses(), samples=1)
        start = int((plan.fast_start - result.start).total_seconds() // 60)
        end = int((plan.fast_end - result.start).total_seconds() // 60)
        return result.point[start:end].min()

    assert lowest_during_fast(plan_b()) >= lowest_during_fast(PLAN_A)


def test_the_warm_up_day_uses_the_usual_doses_before_the_plan():
    from rozmarra.twin.simulate import plan_timeline

    doses = [UsualDose("glimepiride", 2, time(8, 0))]
    _, _, _, timeline_doses, _, morning = plan_timeline(PLAN_A, doses)
    before = [d for d in timeline_doses if d.minute < WARMUP_MIN]
    assert len(before) >= 2, "The usual doses of the days before the plan are included."
    assert 0 <= morning < WARMUP_MIN, "P0 is calibrated on the usual day."


@pytest.mark.parametrize("samples", [1, 5])
def test_the_first_sample_is_the_most_likely_twin(samples):
    values = PROFILE.sample(samples, np.random.default_rng(1))
    assert values["S_I"][0] == pytest.approx(np.exp(PROFILE.log_mean[1]))


def test_the_band_without_noise_is_unchanged_by_default():
    default = simulate_plan(PLAN_A, PROFILE, SUNITA.usual_doses(), samples=20)
    without = simulate_plan(PLAN_A, PROFILE, SUNITA.usual_doses(), samples=20, include_noise=False)
    np.testing.assert_array_equal(default.p10, without.p10)
    np.testing.assert_array_equal(default.p90, without.p90)


def test_noise_widens_the_band_but_leaves_the_most_likely_twin_unchanged():
    plain = simulate_plan(PLAN_A, PROFILE, SUNITA.usual_doses(), samples=50)
    noisy = simulate_plan(
        PLAN_A, PROFILE, SUNITA.usual_doses(), samples=50, include_noise=True, keep_curves=True
    )
    np.testing.assert_array_equal(plain.point, noisy.point)
    assert np.mean(noisy.p90 - noisy.p10) > np.mean(plain.p90 - plain.p10)
    assert noisy.curves.min() >= CGM_RANGE_MG_DL[0]
    assert noisy.curves.max() <= CGM_RANGE_MG_DL[1]


def test_the_noisy_band_is_reproducible():
    first = simulate_plan(PLAN_A, PROFILE, SUNITA.usual_doses(), samples=10, include_noise=True)
    second = simulate_plan(PLAN_A, PROFILE, SUNITA.usual_doses(), samples=10, include_noise=True)
    np.testing.assert_array_equal(first.p10, second.p10)


def test_draws_outside_the_ranges_are_drawn_again_instead_of_clipped():
    i = PROFILE.names.index("gamma_su")
    bound = next(p.low for p in FITTED if p.name == "gamma_su")
    mean = PROFILE.log_mean.copy()
    mean[i] = np.log(bound) + 0.05
    profile = replace(PROFILE, log_mean=mean)
    clipped = profile.sample(400, np.random.default_rng(3))["gamma_su"]
    redrawn = profile.sample(400, np.random.default_rng(3), resample_out_of_bounds=True)
    assert np.isclose(clipped[1:], bound).sum() > 50, "Clipping piles draws up at the limit."
    assert not np.isclose(redrawn["gamma_su"][1:], bound).any()
    assert redrawn["gamma_su"].min() >= bound
    assert redrawn["gamma_su"][0] == pytest.approx(np.exp(mean[i]))
    for p in FITTED:
        assert redrawn[p.name].min() >= p.low * (1 - 1e-9)
        assert redrawn[p.name].max() <= p.high * (1 + 1e-9)


def test_comparing_plans_that_differ_only_in_sulfonylurea_dose_is_refused():
    lower_dose = PLAN_A.model_copy(deep=True)
    for dose in lower_dose.medicines:
        if dose.name == "glimepiride":
            dose.dose = 1.0
    with pytest.raises(SulfonylureaDoseComparison, match=SULFONYLUREA_DOSE_MESSAGE):
        compare_plans(PLAN_A, lower_dose, PROFILE, SUNITA.usual_doses(), samples=5)

    omitted = PLAN_A.model_copy(deep=True)
    omitted.medicines = [d for d in omitted.medicines if d.name != "glimepiride"]
    with pytest.raises(SulfonylureaDoseComparison):
        compare_plans(PLAN_A, omitted, PROFILE, SUNITA.usual_doses(), samples=5)


def test_comparing_plans_is_allowed_when_timing_or_another_medicine_changes():
    moved = PLAN_A.model_copy(deep=True)
    sargi = moved.meals[0].time
    for dose in moved.medicines:
        if dose.name == "glimepiride":
            dose.time = sargi
    first, second = compare_plans(PLAN_A, moved, PROFILE, SUNITA.usual_doses(), samples=5)
    assert first.point.shape == second.point.shape

    identical_a, identical_b = compare_plans(
        PLAN_A, PLAN_A, PROFILE, SUNITA.usual_doses(), samples=5
    )
    np.testing.assert_array_equal(identical_a.point, identical_b.point)
