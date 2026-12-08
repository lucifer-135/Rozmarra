import numpy as np
import pandas as pd
import pytest

from rozmarra.data.harmonise import (
    REAL_OPEN,
    RESTRICTED_HOSPITAL,
    event,
    events_frame,
    long_signal,
)
from rozmarra.fasting.meals import FoodCategory
from rozmarra.twin.fit import (
    FORECAST_HORIZONS,
    IncompleteRecordError,
    PatientData,
    forecast_pairs,
    forecast_windows,
    load_patient,
    twin_simulator,
)
from rozmarra.twin.medicines import Dose, Meal
from rozmarra.twin.model import CENTRES
from rozmarra.twin.report import OPEN_DATASETS, usable_patients

START = pd.Timestamp("2000-01-01")


def patients_table() -> pd.DataFrame:
    rows = [
        ("SH-1", "ShanghaiT2DM", False, False, "type_2_diabetes"),
        ("SH-2", "ShanghaiT2DM", True, False, "type_2_diabetes"),
        ("SH-3", "ShanghaiT2DM", False, True, "type_2_diabetes"),
        ("CG-1", "CGMacros", None, None, "type_2_diabetes"),
        ("CG-2", "CGMacros", None, None, "healthy"),
        ("HX-0001", "HospitalCGM", None, None, None),
    ]
    columns = [
        "patient_id",
        "dataset",
        "uses_insulin_pump",
        "has_intravenous_insulin",
        "diabetes_status",
    ]
    return pd.DataFrame(rows, columns=columns)


def test_the_open_datasets_are_chosen_by_default_with_their_rules():
    assert OPEN_DATASETS == ("ShanghaiT2DM", "CGMacros")
    assert usable_patients(patients_table())["patient_id"].tolist() == ["SH-1", "CG-1"]


def test_the_eligible_datasets_are_a_parameter():
    chosen = usable_patients(patients_table(), datasets=("HospitalCGM",))
    assert chosen["patient_id"].tolist() == ["HX-0001"]
    assert usable_patients(patients_table(), datasets=["CGMacros"])["patient_id"].tolist() == [
        "CG-1"
    ]


@pytest.mark.parametrize("datasets", [("Shanghai",), ("HospitalCGM",), ()])
def test_no_usable_patient_stops_the_selection(datasets):
    open_only = patients_table().query("dataset != 'HospitalCGM'")
    with pytest.raises(ValueError, match="usable patients|eligible datasets"):
        usable_patients(open_only, datasets=datasets)


def cgm(pid: str, source: str, days: int = 3) -> pd.DataFrame:
    times = pd.Series(pd.date_range(START, periods=days * 96, freq="15min"))
    values = pd.Series(120 + 20 * np.sin(np.arange(len(times)) / 10))
    return long_signal(
        pid,
        times,
        values,
        signal="glucose_cgm",
        unit="mg/dL",
        dataset="HospitalCGM",
        device="CGM",
        timezone="Asia/Kolkata",
        source=source,
    )


def events(pid: str, meals: bool = True, doses: bool = True, carbs: float | None = 45.0):
    rows = []
    if meals:
        details = {"carbs_g": carbs} if carbs is not None else {}
        rows.append(event(pid, START + pd.Timedelta(hours=8), "meal", details))
    if doses:
        rows.append(
            event(
                pid,
                START + pd.Timedelta(hours=7),
                "insulin",
                {
                    "name": "insulin_glargine",
                    "dose": 10.0,
                    "unit": "units",
                    "route": "subcutaneous",
                },
            )
        )
    return events_frame(rows).astype({"start": "datetime64[ns]", "end": "datetime64[ns]"})


def patient(pid: str, source: str, egfr: float | None = 72.0, dataset: str = "HospitalCGM"):
    return pd.Series(
        {
            "patient_id": pid,
            "dataset": dataset,
            "source": source,
            "egfr": egfr if egfr is not None else float("nan"),
            "weight_kg": 70.0,
        }
    )


def test_a_complete_restricted_record_is_loaded():
    data = load_patient(
        patient("HX-0001", RESTRICTED_HOSPITAL),
        cgm("HX-0001", RESTRICTED_HOSPITAL),
        events("HX-0001"),
    )
    assert data is not None
    assert data.source == RESTRICTED_HOSPITAL
    assert data.egfr == 72.0
    assert len(data.meals) == 1 and len(data.doses) == 1


@pytest.mark.parametrize(
    ("record", "missing"),
    [
        ({"meals": False}, "meals"),
        ({"doses": False}, "doses"),
        ({"egfr": None}, "eGFR"),
        ({"carbs": None}, "carbohydrates"),
    ],
)
def test_a_restricted_record_with_a_missing_input_is_not_fitted(record, missing):
    egfr = record.pop("egfr", 72.0)
    with pytest.raises(IncompleteRecordError, match=missing):
        load_patient(
            patient("HX-0001", RESTRICTED_HOSPITAL, egfr=egfr),
            cgm("HX-0001", RESTRICTED_HOSPITAL),
            events("HX-0001", **record),
        )


def test_open_records_keep_the_current_defaults():
    data = load_patient(
        patient("SH-1", REAL_OPEN, egfr=None, dataset="ShanghaiT2DM"),
        cgm("SH-1", REAL_OPEN),
        events("SH-1", meals=False, doses=False),
    )
    assert data is not None
    assert data.source == REAL_OPEN
    assert data.egfr == 90.0
    assert data.meals == [] and data.doses == []


def test_a_record_with_an_unknown_source_is_refused():
    with pytest.raises(ValueError, match="source"):
        load_patient(patient("HX-0001", "hospital"), cgm("HX-0001", REAL_OPEN), events("HX-0001"))


def _synthetic_patient(meals=(), doses=(), mets: np.ndarray | None = None) -> PatientData:
    minutes = 2 * 1440
    cgm_minute = np.arange(0, minutes, 15)
    return PatientData(
        patient_id="SYN-1",
        dataset="ShanghaiT2DM",
        start=START,
        minutes=minutes,
        cgm_minute=cgm_minute,
        cgm_value=np.full(len(cgm_minute), 140.0),
        interval_min=15,
        meals=list(meals),
        doses=list(doses),
        mets=np.ones(minutes) if mets is None else mets,
        body_weight=70.0,
        I_b=10.0,
        egfr=90.0,
        cr_factor=1.0,
        fasting_glucose=140.0,
        split_minute=1440,
    )


def _run_forecasts(data: PatientData):
    forecasts = forecast_windows(data)
    return forecasts, forecast_pairs(twin_simulator(data), dict(CENTRES), forecasts)


def test_forecasts_ignore_future_meals_doses_and_activity():
    forecasts, base = _run_forecasts(_synthetic_patient())
    start = int(forecasts.starts[1])  # 1500, with 1440 at index 0 and 1560 at index 2

    _, with_meal = _run_forecasts(
        _synthetic_patient(meals=[Meal(start + 30, 60.0, FoodCategory.MIXED)])
    )
    _, with_dose = _run_forecasts(
        _synthetic_patient(doses=[Dose(start + 30, "insulin_aspart", 6.0)])
    )
    mets_after = np.ones(2 * 1440)
    mets_after[start + 15 : start + 90] = 6.0
    _, with_activity = _run_forecasts(_synthetic_patient(mets=mets_after))

    for horizon in FORECAST_HORIZONS:
        np.testing.assert_allclose(with_meal[horizon]["twin"][:2], base[horizon]["twin"][:2])
        np.testing.assert_allclose(with_dose[horizon]["twin"][:2], base[horizon]["twin"][:2])
        assert with_activity[horizon]["twin"][1] == pytest.approx(base[horizon]["twin"][1])

    # Activity at the forecast start counts only for the first minute, not for later minutes.
    mets_only_start = np.ones(2 * 1440)
    mets_only_start[int(forecasts.starts[2])] = 6.0
    _, only_start_activity = _run_forecasts(_synthetic_patient(mets=mets_only_start))
    for horizon in FORECAST_HORIZONS:
        assert with_activity[horizon]["twin"][2] == pytest.approx(
            only_start_activity[horizon]["twin"][2]
        )


def test_forecasts_use_meals_and_doses_at_or_before_the_start():
    forecasts, base = _run_forecasts(_synthetic_patient())
    start = int(forecasts.starts[1])

    _, meal_before = _run_forecasts(
        _synthetic_patient(meals=[Meal(start - 30, 60.0, FoodCategory.MIXED)])
    )
    _, meal_at_start = _run_forecasts(
        _synthetic_patient(meals=[Meal(start, 60.0, FoodCategory.MIXED)])
    )
    _, dose_before = _run_forecasts(
        _synthetic_patient(doses=[Dose(start - 30, "insulin_aspart", 6.0)])
    )

    assert meal_before[60]["twin"][1] > base[60]["twin"][1] + 5.0
    assert meal_at_start[60]["twin"][1] > base[60]["twin"][1] + 5.0
    assert meal_at_start[60]["twin"][0] == pytest.approx(base[60]["twin"][0])
    assert dose_before[60]["twin"][1] < base[60]["twin"][1] - 1.0
