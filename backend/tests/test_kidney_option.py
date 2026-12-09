from __future__ import annotations

from datetime import date, datetime, time

import numpy as np

from rozmarra.fasting.meals import FoodCategory
from rozmarra.fasting.plan import FastingPlan, PlannedMeal, PlannedMedicine
from rozmarra.fasting.templates import UsualDose
from rozmarra.twin import model
from rozmarra.twin.medicines import Dose, Meal, adjusted_curve
from rozmarra.twin.simulate import (
    TwinProfile,
    build_forcing,
    morning_inputs,
    population_parameters,
    simulate_plan,
)
from rozmarra.twin.solver import integrate


def _fasting_plan_below_renal_threshold() -> tuple[FastingPlan, list[UsualDose]]:
    fast_day = date(2026, 11, 5)
    plan = FastingPlan(
        patient_id="SY-KIDNEY",
        plan_name="Plan A: usual morning sulfonylurea",
        template_id="custom",
        fast_type="custom",
        date=fast_day,
        city="Dhanbad",
        fast_start=datetime.combine(fast_day, time(6, 0)),
        fast_end=datetime.combine(fast_day, time(20, 0)),
        water_allowed=True,
        meals=[
            PlannedMeal(
                time=datetime.combine(fast_day, time(20, 15)),
                label="Evening meal",
                food_category=FoodCategory.MIXED,
                carbs_g=40.0,
                breaks_fast=True,
            )
        ],
        medicines=[
            PlannedMedicine(
                name="glimepiride",
                dose=2.0,
                time=datetime.combine(fast_day, time(7, 30)),
                usual_dose=2.0,
                usual_time=datetime.combine(fast_day, time(7, 30)),
            )
        ],
    )
    usual_doses = [UsualDose(name="glimepiride", dose=2.0, time=time(7, 30))]
    return plan, usual_doses


def _profile(egfr: float, *, kidney_effects: bool | None = None) -> TwinProfile:
    kwargs = {"kidney_effects": kidney_effects} if kidney_effects is not None else {}
    base = TwinProfile.population(
        G_b=95.0,
        I_b=10.0,
        body_weight=70.0,
        egfr=egfr,
        **kwargs,
    )
    values = {n: model.CENTRES[n] for n in model.FITTED_NAMES}
    values["S_I"] = 4e-4
    return base.with_parameters(values)


def test_kidney_option_is_off_by_default_and_egfr_does_not_change_simulation():
    default_low = _profile(30.0)
    default_normal = _profile(90.0)
    assert default_low.kidney_effects is False
    assert default_low.kidney_factor == 1.0
    assert population_parameters(105.0, 10.0, 70.0, 30.0).clearance_factor[0] == 1.0

    plan, usual_doses = _fasting_plan_below_renal_threshold()
    sim_low = simulate_plan(plan, default_low, usual_doses, samples=20, seed=17)
    sim_normal = simulate_plan(plan, default_normal, usual_doses, samples=20, seed=17)

    assert sim_low.point.max() < 180.0
    assert sim_normal.point.max() < 180.0
    np.testing.assert_array_equal(sim_low.point, sim_normal.point)
    np.testing.assert_array_equal(sim_low.p50, sim_normal.p50)


def test_kidney_option_on_lengthens_sulfonylurea_action_with_lower_egfr():
    low = _profile(30.0, kidney_effects=True)
    normal = _profile(90.0, kidney_effects=True)
    assert low.kidney_factor < normal.kidney_factor == 1.0

    curve_low = adjusted_curve("glimepiride", 1.0, low.kidney_factor)
    curve_normal = adjusted_curve("glimepiride", 1.0, normal.kidney_factor)
    assert curve_low.half_life_min > curve_normal.half_life_min
    assert curve_low.t_max_min > curve_normal.t_max_min

    minutes = 30 * 60
    doses = [Dose(0, "glimepiride", 2.0)]
    forcing_low = build_forcing([], doses, minutes, 70.0, kidney_factor=low.kidney_factor)
    forcing_normal = build_forcing([], doses, minutes, 70.0, kidney_factor=normal.kidney_factor)
    assert forcing_low.secretagogue[18 * 60] > forcing_normal.secretagogue[18 * 60]
    assert forcing_low.secretagogue.sum() > forcing_normal.secretagogue.sum()


def test_kidney_option_on_slows_insulin_clearance_with_lower_egfr():
    p_low = population_parameters(115.0, 10.0, 70.0, 30.0, kidney_effects=True)
    p_normal = population_parameters(115.0, 10.0, 70.0, 90.0, kidney_effects=True)
    assert p_low.clearance_factor[0] < p_normal.clearance_factor[0] == 1.0

    doses = [Dose(60, "insulin_aspart", 6.0)]
    meals = [Meal(60, 45.0, FoodCategory.MIXED)]
    forcing = build_forcing(meals, doses, 600, 70.0)
    p_low = model.calibrate_production(p_low, morning_inputs(forcing, 0))
    p_normal = model.calibrate_production(p_normal, morning_inputs(forcing, 0))

    traj_low = integrate(*model.steady_start(p_low, forcing.column(0)), p_low, forcing)
    traj_normal = integrate(*model.steady_start(p_normal, forcing.column(0)), p_normal, forcing)

    assert traj_low.I[:, 180:].mean() > traj_normal.I[:, 180:].mean()
    assert traj_low.I[0, 240] > traj_normal.I[0, 240]


def test_kidney_option_on_gives_lower_simulated_minimum_glucose_with_lower_egfr():
    plan, usual_doses = _fasting_plan_below_renal_threshold()
    low = _profile(30.0, kidney_effects=True)
    normal = _profile(90.0, kidney_effects=True)

    sim_low = simulate_plan(plan, low, usual_doses, samples=20, seed=17)
    sim_normal = simulate_plan(plan, normal, usual_doses, samples=20, seed=17)

    assert sim_low.point.min() < sim_normal.point.min()
    assert sim_low.p50.min() < sim_normal.p50.min()
