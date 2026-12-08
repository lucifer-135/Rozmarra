"""The G5 analysis on hospital records, in an aggregate-only form for an offline batch run.

G5 compares the rate of level 2 low blood sugar on fasting days with the rate on non-fasting
days. Hospital staff run this step inside the hospital on a table that
rozmarra.data.hospital has checked. The step returns two aggregate tables and nothing else:

- counts: the people, the person-days and the level 2 events for each festival flag and
  drug class;
- rate_ratios: the rate of level 2 events on fasting days divided by the rate on
  non-fasting days, for all people and for each drug class, with an exact 95% confidence
  interval. Days flagged "unknown" appear in the counts but not in the rate ratios.

Definitions:

- A level 2 event starts when glucose stays below 54 mg/dL for at least 15 minutes, and
  ends when glucose stays at or above 54 mg/dL for at least 15 minutes. Readings count as
  "in a row" only when no reading is missing between them. Each event belongs to the day on
  which it starts.
- A person-day counts only when at least 70% of the expected CGM readings of that day are
  present, so that a short wear day does not lower the rate.

Small cells: every count below 10 is shown as "<10". When one cell of a festival flag is
suppressed, the smallest other cell of that flag is shown as "withheld" too, because the
pooled row would otherwise reveal the small count by subtraction. A rate ratio is withheld
when any count behind it is hidden. The results are descriptive, not causal.

The step reads no file, writes no file and imports no network or API code, so that hospital
IT can review it as an offline batch step. The level 2 rule is written out here, not
imported from the alert model, so that this module can be reviewed on its own.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
from scipy.stats import beta

from rozmarra.data.hospital import DRUG_CLASSES, FESTIVAL_FLAGS, MINUTES_PER_DAY, validate

LEVEL2_MG_DL = 54.0
MIN_DURATION_MIN = 15
COMPLETENESS = 0.7
MIN_CELL = 10
SUPPRESSED = "<10"
WITHHELD = "withheld"
CONFIDENCE = 0.95
POOLED = "all"
MEASURES = ("people", "person_days", "level2_events")
# The measures that add up across drug classes to the pooled row of the rate ratios.
ADDITIVE = ("person_days", "level2_events")


@dataclass(frozen=True)
class G5Tables:
    counts: pd.DataFrame
    rate_ratios: pd.DataFrame


# --- Level 2 events --------------------------------------------------------------------------


def readings_in_a_row(interval_min: int) -> int:
    """The readings that cover 15 minutes: 3 for 5-minute data and 2 for 15-minute data."""
    return max(2, int(np.ceil(MIN_DURATION_MIN / interval_min)))


def level2_event_starts(minutes: np.ndarray, values: np.ndarray, interval_min: int) -> list[int]:
    """The minute at which each level 2 event starts, in one person's sorted CGM series."""
    minutes = np.asarray(minutes)
    below = np.asarray(values, dtype=float) < LEVEL2_MG_DL
    needed = readings_in_a_row(interval_min)
    # Two readings are "in a row" when the time between them is at most 1.5 intervals.
    breaks = np.concatenate([[True], np.diff(minutes) > 1.5 * interval_min])
    starts: list[int] = []
    run_below = run_above = 0
    in_event = False
    for i in range(len(minutes)):
        if breaks[i]:
            run_below = run_above = 0
        if below[i]:
            run_below += 1
            run_above = 0
            if not in_event and run_below >= needed:
                starts.append(int(minutes[i - needed + 1]))
                in_event = True
        else:
            run_above += 1
            run_below = 0
            if in_event and run_above >= needed:
                in_event = False
    return starts


def _person_days(table: pd.DataFrame) -> pd.DataFrame:
    """One row for each complete day of each person, with the day's flags and its events.

    The rows carry the pseudo ID, so this table never leaves this module.
    """
    rows = []
    for pid, person in table.groupby("pseudo_id", sort=True):
        minutes = (person["day_index"] * MINUTES_PER_DAY + person["minute_of_day"]).to_numpy()
        if len(minutes) < 2:
            continue
        interval = max(1, int(round(float(np.median(np.diff(minutes))))))
        starts = level2_event_starts(minutes, person["glucose_mg_dl"].to_numpy(), interval)
        events_by_day = pd.Series([s // MINUTES_PER_DAY for s in starts], dtype=int).value_counts()
        expected = MINUTES_PER_DAY / interval
        for day_index, readings in person.groupby("day_index"):
            if len(readings) < COMPLETENESS * expected:
                continue
            rows.append(
                (
                    pid,
                    int(day_index),
                    readings["festival_flag"].iloc[0],
                    readings["drug_class"].iloc[0],
                    int(events_by_day.get(day_index, 0)),
                )
            )
    columns = ["pseudo_id", "day_index", "festival_flag", "drug_class", "level2_events"]
    return pd.DataFrame(rows, columns=columns)


# --- Small cells -----------------------------------------------------------------------------


def complementary_suppression(values: pd.Series) -> pd.Series:
    """Which cells of one festival flag to hide: those below 10, and a second cell if needed.

    A single hidden cell could be recovered from the pooled total by subtraction, so the
    smallest shown cell is hidden as well.
    """
    hidden = values < MIN_CELL
    if hidden.sum() == 1 and (~hidden).any():
        hidden[values[~hidden].idxmin()] = True
    return hidden


def _shown(value: int, hidden: bool) -> int | str:
    if not hidden:
        return int(value)
    return SUPPRESSED if value < MIN_CELL else WITHHELD


# --- The rate ratio --------------------------------------------------------------------------


def rate_ratio_interval(
    events_a: int, time_a: float, events_b: int, time_b: float, confidence: float = CONFIDENCE
) -> tuple[float, float, float]:
    """The rate ratio of group a to group b, with an exact confidence interval.

    Given the total number of events, the events of group a follow a binomial distribution,
    so the Clopper-Pearson interval of that share converts into an interval for the ratio.
    """
    if time_a <= 0 or time_b <= 0:
        raise ValueError("Both groups need person-days above zero for a rate ratio.")
    alpha = 1 - confidence

    def ratio_of(share: float) -> float:
        return np.inf if share >= 1 else share / (1 - share) * time_b / time_a

    lower = beta.ppf(alpha / 2, events_a, events_b + 1) if events_a > 0 else 0.0
    upper = beta.ppf(1 - alpha / 2, events_a + 1, events_b) if events_b > 0 else 1.0
    estimate = np.inf if events_b == 0 else (events_a / time_a) / (events_b / time_b)
    return float(estimate), float(ratio_of(lower)), float(ratio_of(upper))


def _people_with_both_day_types(days: pd.DataFrame) -> int:
    flags = days.groupby("pseudo_id")["festival_flag"].agg(set)
    return int(sum({"fasting", "non_fasting"} <= f for f in flags))


def _ratio_row(stratum: str, cells: dict, hidden: dict, days: pd.DataFrame) -> dict:
    """One row of the rate ratio table. The cells are keyed by (festival flag, measure)."""
    keys = [
        (flag, measure)
        for flag in ("fasting", "non_fasting")
        for measure in ("level2_events", "person_days")
    ]
    row: dict = {"drug_class": stratum}
    for flag, measure in keys:
        row[f"{flag}_{measure}"] = _shown(cells[flag, measure], hidden[flag, measure])
    both = _people_with_both_day_types(days)
    row["people_with_both_day_types"] = _shown(both, both < MIN_CELL)
    if any(hidden[key] for key in keys):
        row.update(rate_ratio=WITHHELD, lower_95=WITHHELD, upper_95=WITHHELD)
        return row
    ratio, lower, upper = rate_ratio_interval(
        cells["fasting", "level2_events"],
        cells["fasting", "person_days"],
        cells["non_fasting", "level2_events"],
        cells["non_fasting", "person_days"],
    )
    row.update(rate_ratio=round(ratio, 2), lower_95=round(lower, 2), upper_95=round(upper, 2))
    return row


# --- The aggregate tables --------------------------------------------------------------------


def _cell_numbers(days: pd.DataFrame) -> pd.DataFrame:
    """The unsuppressed counts for every festival flag and drug class, including empty cells."""
    grid = pd.MultiIndex.from_product(
        [FESTIVAL_FLAGS, DRUG_CLASSES], names=["festival_flag", "drug_class"]
    )
    if days.empty:
        return pd.DataFrame(0, index=grid, columns=list(MEASURES)).reset_index()
    return (
        days.groupby(["festival_flag", "drug_class"])
        .agg(
            people=("pseudo_id", "nunique"),
            person_days=("day_index", "size"),
            level2_events=("level2_events", "sum"),
        )
        .reindex(grid, fill_value=0)
        .astype(int)
        .reset_index()
    )


def aggregate_tables(table: pd.DataFrame) -> G5Tables:
    """Return the aggregate tables of G5. No output row holds a pseudo ID or a day index."""
    days = _person_days(validate(table))
    numbers = _cell_numbers(days)
    hidden = numbers[list(MEASURES)] < MIN_CELL
    for measure in ADDITIVE:
        for flag in FESTIVAL_FLAGS:
            rows = numbers["festival_flag"] == flag
            hidden.loc[rows, measure] = complementary_suppression(
                numbers.loc[rows, measure]
            ).to_numpy()

    counts = numbers[["festival_flag", "drug_class"]].copy()
    for measure in MEASURES:
        counts[measure] = [
            _shown(v, h) for v, h in zip(numbers[measure], hidden[measure], strict=True)
        ]

    ratios = []
    for drug in DRUG_CLASSES:
        cells, hide = {}, {}
        for flag in ("fasting", "non_fasting"):
            (index,) = np.flatnonzero(
                (numbers["festival_flag"] == flag) & (numbers["drug_class"] == drug)
            )
            for measure in ADDITIVE:
                cells[flag, measure] = int(numbers.at[index, measure])
                hide[flag, measure] = bool(hidden.at[index, measure])
        ratios.append(_ratio_row(drug, cells, hide, days[days["drug_class"] == drug]))
    pooled = {
        (flag, measure): int(numbers.loc[numbers["festival_flag"] == flag, measure].sum())
        for flag in ("fasting", "non_fasting")
        for measure in ADDITIVE
    }
    pooled_hidden = {key: value < MIN_CELL for key, value in pooled.items()}
    ratios.insert(0, _ratio_row(POOLED, pooled, pooled_hidden, days))
    return G5Tables(counts=counts, rate_ratios=pd.DataFrame(ratios))
