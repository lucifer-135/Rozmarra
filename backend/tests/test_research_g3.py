from __future__ import annotations

import pandas as pd
import pytest

from rozmarra.data.harmonise import REAL_OPEN, event
from rozmarra.research import g3


def test_count_pairs_counts_insulin_and_sulfonylurea_strata_on_small_table():
    days = pd.DataFrame(
        [
            # Person A: 3 days in insulin stratum. Days 0-1 and 1-2 qualify; 0-2 has same dose.
            {
                "patient_id": "SH-2001-0",
                "carbs_g": 150.0,
                "insulin_units": 10.0,
                "sulfonylurea_mg": 0.0,
            },
            {
                "patient_id": "SH-2001-0",
                "carbs_g": 160.0,
                "insulin_units": 14.0,
                "sulfonylurea_mg": 0.0,
            },
            {
                "patient_id": "SH-2001-1",
                "carbs_g": 155.0,
                "insulin_units": 10.0,
                "sulfonylurea_mg": 0.0,
            },
            # Person B: insulin dose changed, but carbohydrates differ by 20 g (> 15 g) -> 0 pairs.
            {
                "patient_id": "SH-2002-0",
                "carbs_g": 120.0,
                "insulin_units": 8.0,
                "sulfonylurea_mg": 0.0,
            },
            {
                "patient_id": "SH-2002-0",
                "carbs_g": 140.0,
                "insulin_units": 12.0,
                "sulfonylurea_mg": 0.0,
            },
            # Person C: sulfonylurea dose changed and carbohydrates within 15 g -> 1 pair.
            {
                "patient_id": "SH-2003-0",
                "carbs_g": 180.0,
                "insulin_units": 0.0,
                "sulfonylurea_mg": 2.0,
            },
            {
                "patient_id": "SH-2003-0",
                "carbs_g": 195.0,
                "insulin_units": 0.0,
                "sulfonylurea_mg": 4.0,
            },
            # Person D: missing carbohydrates on one day -> 0 pairs.
            {
                "patient_id": "SH-2004-0",
                "carbs_g": float("nan"),
                "insulin_units": 0.0,
                "sulfonylurea_mg": 2.0,
            },
            {
                "patient_id": "SH-2004-0",
                "carbs_g": 150.0,
                "insulin_units": 0.0,
                "sulfonylurea_mg": 4.0,
            },
        ]
    )
    result = g3.count_pairs(days)
    assert result["held_out_days"] == 9
    assert result["held_out_days_with_carbohydrates"] == 8
    assert result["people"] == 4
    assert result["minimum_people_per_stratum"] == 40
    assert result["insulin"]["pairs"] == 2
    assert result["insulin"]["people"] == 1
    assert result["insulin"]["meets_minimum"] is False
    assert result["sulfonylurea"]["pairs"] == 1
    assert result["sulfonylurea"]["people"] == 1
    assert result["sulfonylurea"]["meets_minimum"] is False


def test_count_pairs_reports_when_minimum_40_people_is_met():
    rows = []
    for p in range(40):
        rows.append(
            {
                "person": f"SH-{3000 + p}",
                "carbs_g": 140.0,
                "insulin_units": 10.0,
                "sulfonylurea_mg": 0.0,
            }
        )
        rows.append(
            {
                "person": f"SH-{3000 + p}",
                "carbs_g": 150.0,
                "insulin_units": 12.0,
                "sulfonylurea_mg": 0.0,
            }
        )
    result = g3.count_pairs(pd.DataFrame(rows))
    assert result["insulin"]["pairs"] == 40
    assert result["insulin"]["people"] == 40
    assert result["insulin"]["meets_minimum"] is True
    assert result["sulfonylurea"]["pairs"] == 0
    assert result["sulfonylurea"]["people"] == 0
    assert result["sulfonylurea"]["meets_minimum"] is False


def test_extract_shanghai_held_out_days_reads_meals_and_doses_on_held_out_days():
    # 10 days of 15-minute CGM readings: first 7 days fitting, last 3 days held-out.
    start = pd.Timestamp("2022-01-01 00:00:00")
    times = pd.date_range(start, periods=10 * 96, freq="15min")
    ts = pd.DataFrame(
        {
            "patient_id": "SH-2010-0",
            "timestamp_local": times,
            "signal": "glucose_cgm",
            "value": 130.0,
            "dataset": "ShanghaiT2DM",
            "source": REAL_OPEN,
        }
    )
    patients = pd.DataFrame(
        [
            {
                "patient_id": "SH-2010-0",
                "dataset": "ShanghaiT2DM",
                "source": REAL_OPEN,
                "uses_insulin_pump": False,
                "has_intravenous_insulin": False,
            }
        ]
    )
    ev = pd.DataFrame(
        [
            # Held-out day 7 (2022-01-08): 2 meals + glargine 10 U + glimepiride 2 mg.
            event("SH-2010-0", "2022-01-08 08:00", "meal", {"carbs_g": 45.0}),
            event("SH-2010-0", "2022-01-08 13:00", "meal", {"carbs_g": 65.0}),
            event(
                "SH-2010-0",
                "2022-01-08 22:00",
                "insulin",
                {"name": "insulin_glargine", "dose": 10.0, "route": "subcutaneous"},
            ),
            event(
                "SH-2010-0",
                "2022-01-08 07:30",
                "medicine",
                {"name": "glimepiride", "dose": 2.0, "route": "oral"},
            ),
            # Held-out day 8 (2022-01-09): meal carbs not recorded -> carbs_g should be NaN.
            event("SH-2010-0", "2022-01-09 08:00", "meal", {"carbs_g": None}),
            # Held-out day 9 (2022-01-10): 1 meal + glargine 12 U + glimepiride 4 mg.
            event("SH-2010-0", "2022-01-10 08:00", "meal", {"carbs_g": 100.0}),
            event(
                "SH-2010-0",
                "2022-01-10 22:00",
                "insulin",
                {"name": "insulin_glargine", "dose": 12.0, "route": "subcutaneous"},
            ),
            event(
                "SH-2010-0",
                "2022-01-10 07:30",
                "medicine",
                {"name": "glimepiride", "dose": 4.0, "route": "oral"},
            ),
        ]
    )
    days = g3.extract_shanghai_held_out_days(patients, ts, ev)
    assert len(days) == 3
    by_date = days.set_index("date")
    assert by_date.loc["2022-01-08", "carbs_g"] == pytest.approx(110.0)
    assert by_date.loc["2022-01-08", "insulin_units"] == pytest.approx(10.0)
    assert by_date.loc["2022-01-08", "sulfonylurea_mg"] == pytest.approx(2.0)
    assert pd.isna(by_date.loc["2022-01-09", "carbs_g"])
    assert by_date.loc["2022-01-10", "carbs_g"] == pytest.approx(100.0)
    counts = g3.count_pairs(days)
    assert counts["insulin"]["pairs"] == 1
    assert counts["sulfonylurea"]["pairs"] == 1


def test_write_markdown_states_exploratory_and_scheduled_dose_limitation(tmp_path):
    summary = g3.count_pairs(pd.DataFrame())
    md_path = tmp_path / "g3_pairs.md"
    g3.write_markdown(summary, md_path)
    text = md_path.read_text(encoding="utf-8")
    assert "exploratory" in text.lower()
    assert "scheduled" in text.lower()
    assert "40" in text
