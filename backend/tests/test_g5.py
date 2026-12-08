import ast
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from scipy.stats import binom

from rozmarra.data import hospital
from rozmarra.research import g5

SAMPLE = Path(__file__).parent / "data" / "hospital_sample.csv"


def day(pid: str, day_index: int, flag: str, drug: str, lows: int = 0, readings: int = 96):
    """One day of 15-minute CGM data at 120 mg/dL with level 2 lows of 45 minutes each."""
    minutes = np.arange(0, 1440, 15)[:readings]
    glucose = np.full(len(minutes), 120.0)
    for k in range(lows):
        first = 8 + 16 * k  # 2:00 am, then every 4 hours
        glucose[first : first + 3] = 50.0
    return pd.DataFrame(
        {
            "pseudo_id": pid,
            "day_index": day_index,
            "festival_flag": flag,
            "minute_of_day": minutes,
            "glucose_mg_dl": glucose,
            "drug_class": drug,
            "egfr_band": "G2",
        }
    )


def person(pid: str, drug: str) -> list[pd.DataFrame]:
    """Three non-fasting days with one low, two fasting days with one low each, one unknown day."""
    return [
        day(pid, 0, "non_fasting", drug, lows=1),
        day(pid, 1, "non_fasting", drug),
        day(pid, 2, "non_fasting", drug),
        day(pid, 3, "fasting", drug, lows=1),
        day(pid, 4, "fasting", drug, lows=1),
        day(pid, 5, "unknown", drug, lows=1),
    ]


def cohort(people_by_drug: dict[str, int]) -> pd.DataFrame:
    frames, number = [], 0
    for drug, count in people_by_drug.items():
        for _ in range(count):
            number += 1
            frames += person(f"HX-{number:04d}", drug)
    return pd.concat(frames, ignore_index=True)


def row(frame: pd.DataFrame, **where) -> pd.Series:
    mask = np.logical_and.reduce([frame[k] == v for k, v in where.items()])
    (index,) = np.flatnonzero(mask)
    return frame.iloc[index]


# --- Level 2 events --------------------------------------------------------------------------


def test_two_15_minute_readings_below_54_make_one_level_2_event():
    minutes = np.arange(0, 75, 15)
    assert g5.level2_event_starts(minutes, np.array([100, 52, 50, 60, 70.0]), 15) == [15]


def test_one_reading_below_54_is_not_a_level_2_event():
    minutes = np.arange(0, 75, 15)
    assert g5.level2_event_starts(minutes, np.array([100, 52, 60, 60, 70.0]), 15) == []


def test_a_gap_in_the_data_breaks_the_run():
    minutes = np.array([0, 15, 60, 75])
    assert g5.level2_event_starts(minutes, np.array([100, 52, 50, 100.0]), 15) == []


def test_a_level_2_event_ends_only_after_15_minutes_at_or_above_54():
    minutes = np.arange(0, 105, 15)
    one = np.array([52, 50, 60, 50, 51, 70, 70.0])
    assert g5.level2_event_starts(minutes, one, 15) == [0]
    two = np.array([52, 50, 60, 65, 50, 51, 70.0])
    assert g5.level2_event_starts(minutes, two, 15) == [0, 60]


def test_5_minute_data_needs_three_readings_in_a_row():
    minutes = np.arange(0, 40, 5)
    assert g5.level2_event_starts(minutes, np.array([90, 52, 50, 80, 80, 80, 80, 80.0]), 5) == []
    assert g5.level2_event_starts(minutes, np.array([90, 52, 50, 51, 80, 80, 80, 80.0]), 5) == [5]


# --- The rate ratio --------------------------------------------------------------------------


def test_the_exact_interval_matches_the_binomial_tails():
    ratio, lower, upper = g5.rate_ratio_interval(24, 24, 12, 36)
    assert ratio == pytest.approx(3.0)
    assert lower < ratio < upper
    total = 36
    p_lower = lower * 24 / (lower * 24 + 36)
    p_upper = upper * 24 / (upper * 24 + 36)
    assert binom.sf(23, total, p_lower) == pytest.approx(0.025, abs=1e-6)
    assert binom.cdf(24, total, p_upper) == pytest.approx(0.025, abs=1e-6)


def test_the_interval_starts_at_zero_without_events_on_fasting_days():
    ratio, lower, upper = g5.rate_ratio_interval(0, 10, 5, 10)
    assert ratio == 0.0 and lower == 0.0 and upper > 0


# --- The aggregate tables --------------------------------------------------------------------


def test_the_tables_count_events_and_person_days_by_festival_flag_and_drug_class():
    tables = g5.aggregate_tables(cohort({"insulin": 12}))
    fasting = row(tables.counts, festival_flag="fasting", drug_class="insulin")
    assert (fasting["people"], fasting["person_days"], fasting["level2_events"]) == (12, 24, 24)
    usual = row(tables.counts, festival_flag="non_fasting", drug_class="insulin")
    assert (usual["people"], usual["person_days"], usual["level2_events"]) == (12, 36, 12)
    unknown = row(tables.counts, festival_flag="unknown", drug_class="insulin")
    assert unknown["person_days"] == 12
    assert len(tables.counts) == len(hospital.FESTIVAL_FLAGS) * len(hospital.DRUG_CLASSES)


def test_the_rate_ratio_compares_fasting_with_non_fasting_days_only():
    tables = g5.aggregate_tables(cohort({"insulin": 12}))
    for stratum in ("all", "insulin"):
        result = row(tables.rate_ratios, drug_class=stratum)
        assert result["rate_ratio"] == pytest.approx(3.0)
        assert result["lower_95"] < 3.0 < result["upper_95"]
        assert result["people_with_both_day_types"] == 12


def test_counts_below_10_are_suppressed_and_their_ratio_is_withheld():
    tables = g5.aggregate_tables(cohort({"insulin": 12}))
    small = row(tables.counts, festival_flag="fasting", drug_class="sulfonylurea")
    assert (small["people"], small["person_days"], small["level2_events"]) == ("<10",) * 3
    result = row(tables.rate_ratios, drug_class="sulfonylurea")
    assert result["fasting_level2_events"] == "<10"
    assert result["rate_ratio"] == g5.WITHHELD


def test_one_suppressed_cell_hides_a_second_cell_so_that_it_cannot_be_recovered():
    hidden = g5.complementary_suppression(pd.Series([25, 4, 40, 12]))
    assert hidden.tolist() == [False, True, False, True]
    assert g5.complementary_suppression(pd.Series([25, 4, 3, 40])).tolist() == [
        False,
        True,
        True,
        False,
    ]
    assert not g5.complementary_suppression(pd.Series([25, 40])).any()


def test_the_pooled_ratio_stays_safe_when_one_drug_class_is_small():
    tables = g5.aggregate_tables(
        cohort({"insulin": 12, "sulfonylurea": 12, "neither": 12, "both": 1})
    )
    fasting = tables.counts[tables.counts["festival_flag"] == "fasting"]
    shown = fasting.set_index("drug_class")["person_days"]
    assert shown["both"] == "<10"
    assert (shown == g5.WITHHELD).sum() == 1, "A second cell is withheld by complementary rules."
    pooled = row(tables.rate_ratios, drug_class="all")
    assert pooled["fasting_person_days"] == 74
    assert pooled["rate_ratio"] == pytest.approx(3.0)
    withheld_class = shown.index[shown == g5.WITHHELD][0]
    assert row(tables.rate_ratios, drug_class=withheld_class)["rate_ratio"] == g5.WITHHELD


def test_incomplete_days_are_left_out():
    table = pd.concat(
        [cohort({"insulin": 12}), day("HX-0099", 0, "fasting", "insulin", lows=1, readings=20)],
        ignore_index=True,
    )
    fasting = row(g5.aggregate_tables(table).counts, festival_flag="fasting", drug_class="insulin")
    assert (fasting["person_days"], fasting["level2_events"]) == (24, 24)


def test_no_output_row_contains_a_pseudo_id():
    table = cohort({"insulin": 12, "sulfonylurea": 12, "both": 1})
    ids = set(table["pseudo_id"])
    tables = g5.aggregate_tables(table)
    for frame in (tables.counts, tables.rate_ratios):
        assert "pseudo_id" not in frame.columns
        for values in frame.astype(str).itertuples(index=False):
            assert not any(pid in cell for cell in values for pid in ids)


def test_the_sample_file_gives_only_suppressed_cells():
    tables = g5.aggregate_tables(hospital.read_hospital_csv(SAMPLE))
    assert set(tables.counts["person_days"]) == {"<10"}
    assert set(tables.rate_ratios["rate_ratio"]) == {g5.WITHHELD}


def test_the_input_is_checked_against_the_hospital_schema():
    table = cohort({"insulin": 1})
    table["visit_date"] = "3 October 2024"
    with pytest.raises(hospital.HospitalTableError):
        g5.aggregate_tables(table)


# --- An offline batch step -------------------------------------------------------------------

FORBIDDEN = (
    "rozmarra.api",
    "rozmarra.cli",
    "rozmarra.data.download",
    "fastapi",
    "starlette",
    "uvicorn",
    "httpx",
    "requests",
)


def test_the_g5_module_imports_no_network_or_api_code_itself():
    tree = ast.parse(Path(g5.__file__).read_text(encoding="utf-8"))
    imported = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported |= {alias.name for alias in node.names}
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported.add(node.module)
    direct = FORBIDDEN + ("urllib", "http", "socket", "ssl")
    for name in imported:
        assert not any(name == f or name.startswith(f + ".") for f in direct), name


def test_importing_the_g5_module_loads_no_network_or_api_code():
    code = "import sys, rozmarra.research.g5; print('\\n'.join(sorted(sys.modules)))"
    result = subprocess.run(
        [sys.executable, "-c", code], capture_output=True, text=True, check=True
    )
    loaded = set(result.stdout.split())
    for name in FORBIDDEN:
        assert not any(m == name or m.startswith(name + ".") for m in loaded), name
