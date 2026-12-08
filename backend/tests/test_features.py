from dataclasses import replace

import numpy as np
import pandas as pd
import pytest

from rozmarra.fasting.meals import FoodCategory
from rozmarra.ml.features import DAY, PatientSeries, TwinForecaster, point_features
from rozmarra.twin.medicines import Dose, Meal
from rozmarra.twin.simulate import TwinProfile

MINUTES = 2 * DAY + 600
FORECAST_AT = DAY + 600  # 10:00 on the second day, after the last usual morning


def patient(meals, doses) -> PatientSeries:
    cgm_minutes = np.arange(0, MINUTES, 5, dtype=float)
    return PatientSeries(
        patient_id="SY-TEST",
        start=pd.Timestamp("2026-10-01 00:00"),
        minutes=MINUTES,
        cgm_minutes=cgm_minutes,
        cgm_values=120 + 20 * np.sin(2 * np.pi * cgm_minutes / 360),
        interval=5,
        meals=list(meals),
        doses=list(doses),
        activities=[(DAY + 540, DAY + 660, 4.0)],
        fasts=[],
        record={},
        profile=TwinProfile.population(G_b=130, I_b=10, body_weight=65, egfr=90),
    )


def usual_meals():
    return [
        Meal(day * DAY + clock, carbs, FoodCategory.MIXED)
        for day in range(2)
        for clock, carbs in ((510, 50.0), (810, 70.0), (1230, 70.0))
    ]


def usual_doses():
    return [
        Dose(day * DAY + clock, name, amount)
        for day in range(2)
        for clock, name, amount in ((480, "glimepiride", 2.0), (1230, "metformin", 500.0))
    ]


def features(ps, inputs):
    return point_features(ps, np.array([FORECAST_AT]), TwinForecaster(ps, inputs=inputs))


def later_events_changed():
    """The same patient with a larger lunch, extra dose and later activities after t."""
    meals = [replace(m, carbs_g=150.0) if m.minute == DAY + 810 else m for m in usual_meals()] + [
        Meal(DAY + 700, 40.0, FoodCategory.FAST_ABSORBING)
    ]
    doses = usual_doses() + [Dose(DAY + 700, "glimepiride", 4.0)]
    ps = patient(meals, doses)
    return replace(
        ps,
        activities=[(DAY + 540, DAY + 780, 4.0), (DAY + 700, DAY + 800, 6.0)],
    )


def test_changing_meals_doses_or_activities_after_t_leaves_features_unchanged():
    before = features(patient(usual_meals(), usual_doses()), "past")
    after = features(later_events_changed(), "past")
    pd.testing.assert_frame_equal(before, after)


def test_the_planned_inputs_still_use_the_later_meals():
    before = features(patient(usual_meals(), usual_doses()), "planned")
    after = features(later_events_changed(), "planned")
    assert after["twin_carbs_absorbing"].iloc[0] > before["twin_carbs_absorbing"].iloc[0]


def test_the_past_and_planned_inputs_agree_when_nothing_happens_after_the_forecast_time():
    meals = [m for m in usual_meals() if m.minute <= FORECAST_AT]
    doses = [d for d in usual_doses() if d.minute <= FORECAST_AT]
    ps = replace(patient(meals, doses), activities=[(DAY + 540, FORECAST_AT + 1, 4.0)])
    pd.testing.assert_frame_equal(features(ps, "past"), features(ps, "planned"))


def test_forecasts_from_many_starts_match_forecasts_from_each_start_alone():
    ps = patient(usual_meals(), usual_doses())
    forecaster = TwinForecaster(ps)
    starts = np.array([DAY + 300, DAY + 600, DAY + 900, DAY + 1300])
    glucose = np.full(len(starts), 120.0)
    slope = np.zeros(len(starts))
    together = forecaster.run(starts, glucose, slope, 120)
    for i, start in enumerate(starts):
        alone = forecaster.run(np.array([start]), glucose[:1], slope[:1], 120)
        np.testing.assert_allclose(together[i], alone[0])


def test_an_unknown_input_mode_is_refused():
    with pytest.raises(ValueError):
        TwinForecaster(patient(usual_meals(), usual_doses()), inputs="everything")
