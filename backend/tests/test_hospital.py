from pathlib import Path

import pandas as pd
import pytest

from rozmarra.data import hospital
from rozmarra.data.harmonise import RESTRICTED_HOSPITAL, TIMESERIES_COLUMNS

SAMPLE = Path(__file__).parent / "data" / "hospital_sample.csv"


def sample_lines() -> list[str]:
    return SAMPLE.read_text(encoding="utf-8").splitlines()


def write(tmp_path: Path, lines: list[str]) -> Path:
    path = tmp_path / "hospital.csv"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def replace_field(lines: list[str], line_number: int, column: str, value: str) -> list[str]:
    """Change one value. Line 1 is the header, so the first reading is on line 2."""
    header = lines[0].split(",")
    fields = lines[line_number - 1].split(",")
    fields[header.index(column)] = value
    changed = list(lines)
    changed[line_number - 1] = ",".join(fields)
    return changed


def test_the_sample_file_follows_the_schema():
    table = hospital.read_hospital_csv(SAMPLE)
    assert list(table.columns) == list(hospital.COLUMNS)
    assert len(table) == 24
    assert table["pseudo_id"].nunique() == 2
    assert table["day_index"].dtype.kind == "i"
    assert table["minute_of_day"].dtype.kind == "i"
    assert table["glucose_mg_dl"].dtype.kind == "f"
    assert set(table["festival_flag"]) == {"fasting", "non_fasting", "unknown"}
    assert set(table["drug_class"]) <= set(hospital.DRUG_CLASSES)


def test_the_schema_holds_no_calendar_date_and_no_name():
    assert not any("date" in column or "name" in column for column in hospital.COLUMNS)


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        (
            lambda ls: [ls[0] + ",visit_date"] + [line + ",3 October 2024" for line in ls[1:]],
            "not part of the schema: visit_date",
        ),
        (lambda ls: [",".join(line.split(",")[:-1]) for line in ls], "missing: egfr_band"),
        (lambda ls: replace_field(ls, 4, "festival_flag", "Navratri"), "festival_flag"),
        (lambda ls: replace_field(ls, 4, "glucose_mg_dl", "5.6"), "mmol/L"),
        (lambda ls: replace_field(ls, 4, "glucose_mg_dl", "high"), "glucose_mg_dl"),
        (lambda ls: replace_field(ls, 4, "day_index", "2024-10-03"), "day_index"),
        (lambda ls: replace_field(ls, 4, "day_index", "20241003"), "day_index"),
        (lambda ls: replace_field(ls, 4, "minute_of_day", "1440"), "minute_of_day"),
        (lambda ls: replace_field(ls, 4, "minute_of_day", "6:30"), "minute_of_day"),
        (lambda ls: replace_field(ls, 4, "drug_class", "metformin"), "drug_class"),
        (lambda ls: replace_field(ls, 4, "egfr_band", "45"), "egfr_band"),
        (lambda ls: replace_field(ls, 4, "glucose_mg_dl", ""), "empty"),
        (lambda ls: ls + [ls[3]], "more than one reading"),
        (lambda ls: replace_field(ls, 4, "festival_flag", "fasting"), "one value for each day"),
        (lambda ls: replace_field(ls, 4, "drug_class", "both"), "one value for each day"),
    ],
)
def test_anything_unexpected_stops_the_loader_with_a_clear_message(tmp_path, change, expected):
    path = write(tmp_path, change(sample_lines()))
    with pytest.raises(hospital.HospitalTableError) as error:
        hospital.read_hospital_csv(path)
    assert expected in str(error.value)


def test_the_message_gives_the_line_number_and_not_the_value(tmp_path):
    lines = replace_field(sample_lines(), 4, "pseudo_id", "Ramesh Kumar")
    with pytest.raises(hospital.HospitalTableError) as error:
        hospital.read_hospital_csv(write(tmp_path, lines))
    message = str(error.value)
    assert "pseudo_id" in message
    assert "line 4" in message
    assert "Ramesh" not in message, "An error report must never repeat a name."


def test_a_pseudo_id_without_a_digit_is_refused():
    table = hospital.read_hospital_csv(SAMPLE)
    table.loc[table["pseudo_id"] == "HX-0002", "pseudo_id"] = "SUNITA"
    with pytest.raises(hospital.HospitalTableError, match="pseudo_id"):
        hospital.validate(table)


def test_a_table_without_readings_is_refused(tmp_path):
    with pytest.raises(hospital.HospitalTableError, match="no readings"):
        hospital.read_hospital_csv(write(tmp_path, sample_lines()[:1]))


def test_a_missing_file_is_reported():
    with pytest.raises(FileNotFoundError):
        hospital.read_hospital_csv(SAMPLE.with_name("no_such_file.csv"))


def test_the_standard_tables_carry_the_restricted_source_and_no_numeric_egfr():
    timeseries, events, patients = hospital.to_standard_tables(hospital.read_hospital_csv(SAMPLE))
    assert list(timeseries.columns) == TIMESERIES_COLUMNS
    assert set(timeseries["source"]) == {RESTRICTED_HOSPITAL}
    assert set(timeseries["signal"]) == {"glucose_cgm"}
    assert len(timeseries) == 24
    assert events.empty, "The schema carries no meals and no doses."
    assert set(patients["source"]) == {RESTRICTED_HOSPITAL}
    assert set(patients["dataset"]) == {hospital.DATASET}
    assert patients["egfr"].isna().all(), "Only the eGFR band is known, so no number is invented."
    assert patients.set_index("patient_id").loc["HX-0002", "egfr_band"] == "G3a"


def test_the_standard_tables_keep_the_day_and_the_minute():
    timeseries, _, _ = hospital.to_standard_tables(hospital.read_hospital_csv(SAMPLE))
    first = timeseries[timeseries["patient_id"] == "HX-0002"]["timestamp_local"].min()
    offset = first - hospital.NOMINAL_ORIGIN
    assert offset == pd.Timedelta(minutes=600)
    last = timeseries[timeseries["patient_id"] == "HX-0002"]["timestamp_local"].max()
    assert last - hospital.NOMINAL_ORIGIN == pd.Timedelta(days=3, minutes=1425)
