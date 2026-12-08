"""The loader for de-identified CGM tables from a partner hospital (test G5).

The hospital analyst exports one CSV file in UTF-8 with one CGM reading in each row. The
file must have exactly these columns, in any order, and no others:

- pseudo_id: the pseudonym of the person, set by the hospital. It has 3 to 32 letters,
  digits, hyphens or underscores, with at least one digit, for example "HX-0001".
- day_index: the day of the recording, a whole number from 0 to 3660. The analyst counts
  the days from any fixed day inside the hospital.
- festival_flag: "fasting", "non_fasting" or "unknown". The analyst sets the flag for the
  whole day inside the hospital, from the real dates and the clinic notes.
- minute_of_day: the minutes since midnight, a whole number from 0 (12:00 midnight) to
  1439 (11:59 pm).
- glucose_mg_dl: the CGM reading, a number from 20 to 600 mg/dL.
- drug_class: "insulin", "sulfonylurea", "both" or "neither", for the whole day.
- egfr_band: the KDIGO category of the eGFR on that day: "G1" (90 mL/min/1.73 m² or more),
  "G2" (60 to 89), "G3a" (45 to 59), "G3b" (30 to 44), "G4" (15 to 29), "G5" (below 15) or
  "unknown".

The table holds no calendar dates and no names. Only the festival flag and the day index
leave the extraction, so the festival dates, which could identify a person, stay inside the
hospital. The loader checks every column and stops with a clear message when anything is
unexpected, because a silent correction could let a date, a name or a unit error through.
The messages give line numbers, never values, so that an error report cannot repeat a name.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from rozmarra.data.harmonise import (
    RESTRICTED_HOSPITAL,
    TIMESERIES_COLUMNS,
    concat,
    events_frame,
    long_signal,
)

DATASET = "HospitalCGM"
TIMEZONE = "Asia/Kolkata"
DEVICE = "CGM export from the hospital"

COLUMNS = (
    "pseudo_id",
    "day_index",
    "festival_flag",
    "minute_of_day",
    "glucose_mg_dl",
    "drug_class",
    "egfr_band",
)
FESTIVAL_FLAGS = ("fasting", "non_fasting", "unknown")
DRUG_CLASSES = ("insulin", "sulfonylurea", "both", "neither")
EGFR_BANDS = ("G1", "G2", "G3a", "G3b", "G4", "G5", "unknown")
# The flags that describe a whole day, so each day of each person has one value.
DAY_COLUMNS = ("festival_flag", "drug_class", "egfr_band")

# About ten years of days. A larger number is more likely a date written as digits.
MAX_DAY_INDEX = 3660
MINUTES_PER_DAY = 1440
GLUCOSE_RANGE_MG_DL = (20.0, 600.0)
# A digit is required because a pseudonym made only of letters may be a name.
PSEUDO_ID = r"(?=.*\d)[A-Za-z0-9_-]{3,32}"
WHOLE_NUMBER = r"\d+"
SHOWN_LINES = 5

# Day 0 of the standard tables is a fixed nominal date, not the real date, because the
# standard format needs a timestamp and the hospital table has none.
NOMINAL_ORIGIN = pd.Timestamp("2000-01-01")


class HospitalTableError(ValueError):
    """The hospital table does not follow the documented schema."""


def read_hospital_csv(path: Path) -> pd.DataFrame:
    """Read and check a hospital table. Return the checked table, sorted by person and time."""
    path = Path(path)
    if not path.is_file():
        raise FileNotFoundError(f"The hospital table {path} does not exist.")
    # Every value is read as text, so that pandas does not turn a date or a code into a
    # number, and "utf-8-sig" removes the byte order mark that spreadsheet programs add.
    raw = pd.read_csv(path, dtype=str, keep_default_na=False, encoding="utf-8-sig")
    return validate(raw, name=f"The hospital table {path.name}")


def validate(raw: pd.DataFrame, name: str = "The hospital table") -> pd.DataFrame:
    """Check a hospital table against the schema and return it with typed columns.

    The line numbers in the messages count the header as line 1, as in the CSV file.
    """
    columns = [str(c).strip() for c in raw.columns]
    problems = []
    missing = [c for c in COLUMNS if c not in columns]
    unexpected = [c for c in columns if c not in COLUMNS]
    repeated = sorted({c for c in columns if columns.count(c) > 1})
    if missing:
        problems.append(f"These columns are missing: {', '.join(missing)}.")
    if unexpected:
        problems.append(
            f"These columns are not part of the schema: {', '.join(unexpected)}. The table may "
            "hold only the documented columns, so that no date or name leaves the hospital."
        )
    if repeated:
        problems.append(f"These columns appear more than once: {', '.join(repeated)}.")
    if problems:
        raise HospitalTableError(_report(name, problems))

    frame = raw.reset_index(drop=True)
    frame.columns = columns
    if frame.empty:
        raise HospitalTableError(_report(name, ["The table has no readings."]))
    text = {c: frame[c].astype(str).str.strip() for c in COLUMNS}
    present = {c: ~(frame[c].isna() | (text[c] == "")) for c in COLUMNS}

    for column in COLUMNS:
        if (~present[column]).any():
            problems.append(f"The column {column} is empty on {_lines(~present[column])}.")

    def check(column: str, valid: pd.Series, rule: str) -> None:
        bad = present[column] & ~valid
        if bad.any():
            problems.append(f"The column {column} {rule} Check {_lines(bad)}.")

    check(
        "pseudo_id",
        text["pseudo_id"].str.fullmatch(PSEUDO_ID),
        "must hold a pseudonym of 3 to 32 letters, digits, hyphens or underscores with at "
        "least one digit. Names and free text are not allowed.",
    )
    day_index = _whole_numbers(text["day_index"])
    check(
        "day_index",
        day_index.between(0, MAX_DAY_INDEX),
        f"must hold a whole number of days from 0 to {MAX_DAY_INDEX}. Calendar dates are "
        "not allowed.",
    )
    minute = _whole_numbers(text["minute_of_day"])
    check(
        "minute_of_day",
        minute.between(0, MINUTES_PER_DAY - 1),
        "must hold the minutes since midnight, a whole number from 0 (12:00 midnight) to "
        "1439 (11:59 pm).",
    )
    glucose = pd.to_numeric(text["glucose_mg_dl"], errors="coerce")
    low, high = GLUCOSE_RANGE_MG_DL
    check(
        "glucose_mg_dl",
        glucose.between(low, high),
        f"must hold a glucose value from {low:g} to {high:g} mg/dL. Values below {low:g} may "
        "be in mmol/L, which the schema does not accept.",
    )
    for column, allowed in (
        ("festival_flag", FESTIVAL_FLAGS),
        ("drug_class", DRUG_CLASSES),
        ("egfr_band", EGFR_BANDS),
    ):
        check(column, text[column].isin(allowed), f"must hold one of: {', '.join(allowed)}.")
    if problems:
        raise HospitalTableError(_report(name, problems))

    table = pd.DataFrame(
        {
            "pseudo_id": text["pseudo_id"],
            "day_index": day_index.astype(int),
            "festival_flag": text["festival_flag"],
            "minute_of_day": minute.astype(int),
            "glucose_mg_dl": glucose.astype(float),
            "drug_class": text["drug_class"],
            "egfr_band": text["egfr_band"],
        }
    )
    key = ["pseudo_id", "day_index", "minute_of_day"]
    repeated_readings = table.duplicated(key, keep=False)
    if repeated_readings.any():
        problems.append(
            "Some people have more than one reading at the same minute of the same day. "
            f"Check {_lines(repeated_readings)}."
        )
    for column in DAY_COLUMNS:
        values_per_day = table.groupby(["pseudo_id", "day_index"])[column].transform("nunique")
        if (values_per_day > 1).any():
            problems.append(
                f"The column {column} must have one value for each day of each person. "
                f"Check {_lines(values_per_day > 1)}."
            )
    if problems:
        raise HospitalTableError(_report(name, problems))
    return table.sort_values(key).reset_index(drop=True)


def to_standard_tables(table: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Convert a hospital table into the standard time series, events and patients tables.

    Every row carries the source "restricted_hospital". The schema has no meals and no doses,
    so the events table is empty. Only the eGFR band is known, so the numeric eGFR stays
    missing, and the twin fit refuses these records instead of guessing a value.
    """
    table = validate(table)
    times = (
        NOMINAL_ORIGIN
        + pd.to_timedelta(table["day_index"], unit="D")
        + pd.to_timedelta(table["minute_of_day"], unit="min")
    )
    series = [
        long_signal(
            pid,
            times[readings.index],
            readings["glucose_mg_dl"],
            signal="glucose_cgm",
            unit="mg/dL",
            dataset=DATASET,
            device=DEVICE,
            timezone=TIMEZONE,
            source=RESTRICTED_HOSPITAL,
        )
        for pid, readings in table.groupby("pseudo_id", sort=True)
    ]
    # The table is sorted by day, so the last band is the band on the latest day.
    bands = table.groupby("pseudo_id", sort=True)["egfr_band"].last()
    patients = pd.DataFrame(
        {
            "patient_id": bands.index,
            "dataset": DATASET,
            "source": RESTRICTED_HOSPITAL,
            "timezone": TIMEZONE,
            "egfr": np.nan,
            "egfr_band": bands.to_numpy(),
        }
    )
    events = events_frame([]).astype({"start": "datetime64[ns]", "end": "datetime64[ns]"})
    return concat(series, TIMESERIES_COLUMNS), events, patients


def _whole_numbers(text: pd.Series) -> pd.Series:
    """Whole numbers written with digits only. Anything else becomes missing."""
    digits = text.where(text.str.fullmatch(WHOLE_NUMBER).fillna(False).astype(bool))
    return pd.to_numeric(digits, errors="coerce")


def _lines(mask: pd.Series) -> str:
    numbers = (np.flatnonzero(mask.to_numpy(dtype=bool)) + 2).tolist()
    shown = ", ".join(str(n) for n in numbers[:SHOWN_LINES])
    more = len(numbers) - SHOWN_LINES
    words = f"line {shown}" if len(numbers) == 1 else f"lines {shown}"
    return f"{words} and {more} more" if more > 0 else words


def _report(name: str, problems: list[str]) -> str:
    return f"{name} does not follow the schema in rozmarra.data.hospital.\n- " + "\n- ".join(
        problems
    )
