import json

import numpy as np
import pandas as pd
import pytest

from rozmarra.data.harmonise import (
    REAL_OPEN,
    RESTRICTED_HOSPITAL,
    RestrictedExportError,
    long_signal,
    refuse_restricted_export,
)
from rozmarra.twin import report
from rozmarra.twin.fit import PatientData, TwinFit


def patient_data(source: str) -> PatientData:
    return PatientData(
        patient_id="HX-0001",
        dataset="HospitalCGM",
        start=pd.Timestamp("2000-01-01"),
        minutes=1440,
        cgm_minute=np.arange(0, 1440, 15),
        cgm_value=np.full(96, 120.0),
        interval_min=15,
        meals=[],
        doses=[],
        mets=np.ones(1440),
        body_weight=65.0,
        I_b=10.0,
        egfr=90.0,
        cr_factor=1.0,
        fasting_glucose=None,
        source=source,
    )


def twin_fit(source: str) -> TwinFit:
    return TwinFit(
        patient_id="HX-0001",
        dataset="HospitalCGM",
        G_b=120.0,
        I_b=10.0,
        body_weight=65.0,
        egfr=90.0,
        cr_factor=1.0,
        takes_secretagogue=False,
        fitted_names=["S_G"],
        fitted={"S_G": 0.01},
        log_mean=[-4.6],
        log_cov=[[0.01]],
        metrics={"test": {"rmse_mg_dl": 20.0}},
        source=source,
    )


def test_the_source_of_the_time_series_is_a_parameter():
    times = pd.Series(pd.date_range("2000-01-01", periods=3, freq="15min"))
    values = pd.Series([100.0, 105.0, 110.0])
    common = {
        "signal": "glucose_cgm",
        "unit": "mg/dL",
        "dataset": "HospitalCGM",
        "device": "CGM",
        "timezone": "Asia/Kolkata",
    }
    assert set(long_signal("HX-0001", times, values, **common)["source"]) == {REAL_OPEN}
    restricted = long_signal("HX-0001", times, values, source=RESTRICTED_HOSPITAL, **common)
    assert set(restricted["source"]) == {RESTRICTED_HOSPITAL}


def test_an_unknown_source_is_refused():
    times = pd.Series(pd.date_range("2000-01-01", periods=2, freq="15min"))
    with pytest.raises(ValueError, match="hospital"):
        long_signal(
            "HX-0001",
            times,
            pd.Series([100.0, 101.0]),
            signal="glucose_cgm",
            unit="mg/dL",
            dataset="HospitalCGM",
            device="CGM",
            timezone="Asia/Kolkata",
            source="hospital",
        )


def test_the_check_lets_open_data_through_and_stops_restricted_data():
    refuse_restricted_export([REAL_OPEN, REAL_OPEN], "a test file")
    with pytest.raises(RestrictedExportError, match="a test file"):
        refuse_restricted_export([REAL_OPEN, RESTRICTED_HOSPITAL], "a test file")


def test_the_twins_file_is_not_written_for_restricted_data(tmp_path):
    path = tmp_path / "twins.json"
    with pytest.raises(RestrictedExportError):
        report.write_twins([twin_fit(REAL_OPEN), twin_fit(RESTRICTED_HOSPITAL)], path)
    assert not path.exists()


def test_the_twins_file_is_still_written_for_open_data(tmp_path):
    path = tmp_path / "twins.json"
    report.write_twins([twin_fit(REAL_OPEN)], path)
    twins = json.loads(path.read_text(encoding="utf-8"))["twins"]
    assert [t["source"] for t in twins] == [REAL_OPEN]


def test_no_figure_of_a_patient_is_drawn_for_restricted_data(tmp_path):
    path = tmp_path / "patients" / "HX-0001.png"
    with pytest.raises(RestrictedExportError):
        report.plot_patient(patient_data(RESTRICTED_HOSPITAL), twin_fit(RESTRICTED_HOSPITAL), path)
    assert not path.parent.exists()


def test_no_summary_figure_is_drawn_for_restricted_data(tmp_path):
    figure_dir = tmp_path / "figures"
    with pytest.raises(RestrictedExportError):
        report.write_figures([twin_fit(RESTRICTED_HOSPITAL).to_json()], figure_dir)
    assert not figure_dir.exists()


def test_the_fit_command_stops_before_it_fits_or_writes_restricted_data(monkeypatch, tmp_path):
    monkeypatch.setattr(report, "MODELS_DIR", tmp_path / "models")
    monkeypatch.setattr(report, "REPORTS_DIR", tmp_path / "reports")
    monkeypatch.setattr(
        report, "load_all", lambda *args, **kwargs: [patient_data(RESTRICTED_HOSPITAL)]
    )

    def must_not_fit(*args, **kwargs):
        raise AssertionError("A restricted record must not be fitted by the export command.")

    monkeypatch.setattr(report, "fit_and_plot", must_not_fit)
    with pytest.raises(RestrictedExportError):
        report.fit_all(workers=1)
    assert not (tmp_path / "models").exists()
    assert not (tmp_path / "reports").exists()
