"""Exploratory pair count for test G3 on ShanghaiT2DM held-out days.

This module only counts candidate pairs for G3; it does not evaluate counterfactual predictions.
A candidate pair is two complete held-out days of the same ShanghaiT2DM person with a change in
the recorded daily insulin dose or sulfonylurea dose between them and daily carbohydrate totals
within 15 g of each other.

How doses and carbohydrates appear in events.parquet:
- Subcutaneous insulin doses (event_type "insulin", route "subcutaneous") and oral medicines
  (event_type "medicine", route "oral") record individual administrations without a flag saying
  whether a difference between days reflects a scheduled prescription change or a missed, extra
  or unlogged dose.
- Meal carbohydrates in ShanghaiT2DM are estimated from meal text, and entries marked as not
  recorded leave carbs_g empty. Days with missing meal carbohydrates or no meal entries are
  excluded from carbohydrate matching.

Results on open data are exploratory, because the team has already analysed those datasets.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

from rozmarra.config import PROCESSED_DIR, REPORTS_DIR
from rozmarra.data.harmonise import REAL_OPEN
from rozmarra.medicines import MedicineClass, get_medicine
from rozmarra.synth.split import person_of
from rozmarra.twin.fit import FIT_SHARE, MIN_COMPLETENESS
from rozmarra.twin.report import usable_patients

MIN_PEOPLE_PER_STRATUM = 40
MAX_CARB_DIFF_G = 15.0
MINUTES_PER_DAY = 1440


def _persons_series(days: pd.DataFrame) -> pd.Series:
    if "person" in days.columns:
        return days["person"].astype(str)
    return days["patient_id"].astype(str).map(person_of)


def count_pairs(days: pd.DataFrame) -> dict:
    """Count candidate G3 pairs and unique people for insulin and sulfonylurea strata."""
    if days.empty:
        empty_stratum = {
            "pairs": 0,
            "people": 0,
            "minimum_people": MIN_PEOPLE_PER_STRATUM,
            "meets_minimum": False,
        }
        return {
            "held_out_days": 0,
            "held_out_days_with_carbohydrates": 0,
            "people": 0,
            "minimum_people_per_stratum": MIN_PEOPLE_PER_STRATUM,
            "max_carbohydrate_difference_g": MAX_CARB_DIFF_G,
            "insulin": dict(empty_stratum),
            "sulfonylurea": dict(empty_stratum),
        }

    persons = _persons_series(days)
    carbs = pd.to_numeric(days["carbs_g"], errors="coerce")
    insulin = pd.to_numeric(days["insulin_units"], errors="coerce").fillna(0.0)
    sulfonylurea = pd.to_numeric(days["sulfonylurea_mg"], errors="coerce").fillna(0.0)

    working = pd.DataFrame(
        {
            "person": persons,
            "carbs_g": carbs,
            "insulin_units": insulin,
            "sulfonylurea_mg": sulfonylurea,
        }
    )

    insulin_pairs = 0
    insulin_people: set[str] = set()
    su_pairs = 0
    su_people: set[str] = set()

    matched = working[working["carbs_g"].notna()]
    for person, group in matched.groupby("person", sort=True):
        if len(group) < 2:
            continue
        c = group["carbs_g"].to_numpy(dtype=float)
        ins = group["insulin_units"].to_numpy(dtype=float)
        su = group["sulfonylurea_mg"].to_numpy(dtype=float)
        for i in range(len(group) - 1):
            close_carbs = np.abs(c[i + 1 :] - c[i]) <= MAX_CARB_DIFF_G + 1e-9
            ins_diff = close_carbs & (~np.isclose(ins[i + 1 :], ins[i], atol=1e-9))
            su_diff = close_carbs & (~np.isclose(su[i + 1 :], su[i], atol=1e-9))
            if ins_diff.any():
                insulin_pairs += int(ins_diff.sum())
                insulin_people.add(str(person))
            if su_diff.any():
                su_pairs += int(su_diff.sum())
                su_people.add(str(person))

    return {
        "held_out_days": int(len(days)),
        "held_out_days_with_carbohydrates": int(carbs.notna().sum()),
        "people": int(persons.nunique()),
        "minimum_people_per_stratum": MIN_PEOPLE_PER_STRATUM,
        "max_carbohydrate_difference_g": MAX_CARB_DIFF_G,
        "insulin": {
            "pairs": insulin_pairs,
            "people": len(insulin_people),
            "minimum_people": MIN_PEOPLE_PER_STRATUM,
            "meets_minimum": len(insulin_people) >= MIN_PEOPLE_PER_STRATUM,
        },
        "sulfonylurea": {
            "pairs": su_pairs,
            "people": len(su_people),
            "minimum_people": MIN_PEOPLE_PER_STRATUM,
            "meets_minimum": len(su_people) >= MIN_PEOPLE_PER_STRATUM,
        },
    }


def extract_shanghai_held_out_days(
    patients: pd.DataFrame, timeseries: pd.DataFrame, events: pd.DataFrame
) -> pd.DataFrame:
    """Extract complete held-out calendar days with daily carbohydrates and recorded doses."""
    shanghai = usable_patients(patients, datasets=("ShanghaiT2DM",))
    cgm_all = timeseries[timeseries["signal"] == "glucose_cgm"]
    by_ts = dict(tuple(cgm_all.groupby("patient_id")))
    by_ev = dict(tuple(events.groupby("patient_id")))

    rows: list[dict] = []
    for _, patient in shanghai.iterrows():
        pid = str(patient["patient_id"])
        cgm = by_ts.get(pid)
        if cgm is None or len(cgm) < 100:
            continue
        cgm = cgm.sort_values("timestamp_local")
        start = cgm["timestamp_local"].iloc[0].floor("h")
        cgm_minute = (
            ((cgm["timestamp_local"] - start) / pd.Timedelta(minutes=1)).round().astype(int)
        )
        interval = max(1, int(np.median(np.diff(cgm_minute.to_numpy()))))
        expected = MINUTES_PER_DAY / interval

        dates = sorted({(start + pd.Timedelta(minutes=int(m))).date() for m in cgm_minute})
        n_fit = int(np.ceil(FIT_SHARE * len(dates)))
        first_test_day = dates[min(n_fit, len(dates) - 1)]
        split_minute = int(round((pd.Timestamp(first_test_day) - start) / pd.Timedelta(minutes=1)))

        day_counts: dict[date, int] = {}
        for minute in cgm_minute:
            if minute < split_minute:
                continue
            d = (start + pd.Timedelta(minutes=int(minute))).date()
            day_counts[d] = day_counts.get(d, 0) + 1

        patient_events = by_ev.get(pid, events.iloc[:0])
        carbs_by_day: dict[date, float] = {}
        meals_by_day: dict[date, int] = {}
        missing_carbs_days: set[date] = set()
        insulin_by_day: dict[date, float] = {}
        su_by_day: dict[date, float] = {}

        for _, ev in patient_events.iterrows():
            ev_day = pd.Timestamp(ev["start"]).date()
            details = json.loads(ev["details"])
            kind = ev["event_type"]
            if kind == "meal":
                meals_by_day[ev_day] = meals_by_day.get(ev_day, 0) + 1
                carbs = details.get("carbs_g")
                if carbs is None or pd.isna(carbs):
                    missing_carbs_days.add(ev_day)
                else:
                    carbs_by_day[ev_day] = carbs_by_day.get(ev_day, 0.0) + float(carbs)
            elif kind == "insulin" and details.get("route") == "subcutaneous":
                dose = float(details.get("dose", 0.0))
                insulin_by_day[ev_day] = insulin_by_day.get(ev_day, 0.0) + dose
            elif kind == "medicine" and details.get("route") == "oral":
                name = details.get("name")
                if name and get_medicine(name).medicine_class is MedicineClass.SULFONYLUREA:
                    dose = float(details.get("dose", 0.0))
                    su_by_day[ev_day] = su_by_day.get(ev_day, 0.0) + dose

        person = person_of(pid)
        for day in sorted(day_counts):
            if day_counts[day] < MIN_COMPLETENESS * expected:
                continue
            has_complete_carbs = meals_by_day.get(day, 0) > 0 and day not in missing_carbs_days
            rows.append(
                {
                    "person": person,
                    "patient_id": pid,
                    "date": day.isoformat(),
                    "carbs_g": carbs_by_day[day] if has_complete_carbs else float("nan"),
                    "insulin_units": insulin_by_day.get(day, 0.0),
                    "sulfonylurea_mg": su_by_day.get(day, 0.0),
                }
            )
    return pd.DataFrame(rows)


def write_markdown(summary: dict, path: Path) -> None:
    """Write a short plain-language report for the G3 pair count."""
    ins = summary["insulin"]
    su = summary["sulfonylurea"]
    lines = [
        "# Exploratory G3 pair count on ShanghaiT2DM open data",
        "",
        "These counts come from the ShanghaiT2DM open dataset. Because the team has already "
        "analysed that dataset, this count is exploratory.",
        "",
        "## How doses and carbohydrates are recorded",
        "",
        "In `events.parquet`, subcutaneous insulin (`event_type` `insulin`, `route` "
        "`subcutaneous`) and oral medicines (`event_type` `medicine`, `route` `oral`) record "
        "individual administrations with their dose and time, without a field indicating whether "
        "a day-to-day difference is a scheduled prescription change or a missed, extra or unlogged "
        "dose. A scheduled dose change therefore cannot be identified directly, so the counts "
        "below reflect pairs of complete held-out days with a change in the recorded daily total "
        "dose. Meal carbohydrates in ShanghaiT2DM are estimated from meal text, and days with "
        "missing meal carbohydrate entries or no logged meals are excluded from matching.",
        "",
        f"Across {summary['people']} usable ShanghaiT2DM people and {summary['held_out_days']} "
        f"complete held-out days ({summary['held_out_days_with_carbohydrates']} with complete "
        f"estimated carbohydrates), pairs require daily carbohydrates within "
        f"{summary['max_carbohydrate_difference_g']:g} g.",
        "",
        "| Stratum | Candidate pairs | People with a pair | Minimum required | Meets minimum |",
        "|---|---|---|---|---|",
        f"| Insulin | {ins['pairs']} | {ins['people']} | {ins['minimum_people']} | "
        f"{'Yes' if ins['meets_minimum'] else 'No'} |",
        f"| Sulfonylurea | {su['pairs']} | {su['people']} | {su['minimum_people']} | "
        f"{'Yes' if su['meets_minimum'] else 'No'} |",
        "",
    ]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines), encoding="utf-8")


def run(write: bool = True) -> dict:
    """Count candidate G3 pairs in ShanghaiT2DM open data and optionally write the report."""
    patients = pd.read_parquet(PROCESSED_DIR / "patients.parquet")
    timeseries = pd.read_parquet(PROCESSED_DIR / "timeseries.parquet")
    events = pd.read_parquet(PROCESSED_DIR / "events.parquet")
    days = extract_shanghai_held_out_days(patients, timeseries, events)
    summary = count_pairs(days)
    summary["created_on"] = date.today().isoformat()
    summary["source"] = REAL_OPEN
    summary["dataset"] = "ShanghaiT2DM"
    summary["scheduled_dose_change_identifiable"] = False
    summary["note"] = (
        "Exploratory count on ShanghaiT2DM open data; the team has already analysed this dataset. "
        "events.parquet records individual administrations without a scheduled-change flag, so "
        "counts reflect recorded daily total dose differences on complete held-out days with "
        "complete estimated meal carbohydrates within 15 g."
    )
    if write:
        out = REPORTS_DIR / "research"
        out.mkdir(parents=True, exist_ok=True)
        (out / "g3_pairs.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
        write_markdown(summary, out / "g3_pairs.md")
    return summary
