import pandas as pd

from rozmarra.ml.evaluate import bootstrap, bootstrap_with_events, person_groups
from rozmarra.ml.train import split_patients
from rozmarra.synth.split import person_of

PERIODS = ["SH-2001-0", "SH-2001-1", "SH-2002-0", "SH-2003-0", "SH-2003-1", "CM-04", "CM-05"]
TWO_PERIODS = ("SH-2001", "SH-2003")


def table() -> pd.DataFrame:
    rows = []
    for pid in PERIODS:
        for i in range(8):
            low = i % 4 == 0
            rows.append({"patient_id": pid, "minute": 15 * i, "label": int(low), "p": 0.3 * low})
    return pd.DataFrame(rows)


def test_the_two_periods_of_one_person_form_one_bootstrap_group():
    groups = person_groups(table())
    assert set(groups) == {"SH-2001", "SH-2002", "SH-2003", "CM-04", "CM-05"}
    assert len(groups["SH-2001"]) == 16


def test_two_periods_of_one_person_are_always_resampled_together():
    def periods_drawn_together(sample: pd.DataFrame) -> dict:
        counts = sample["patient_id"].value_counts()
        together = all(
            counts.get(f"{person}-0", 0) == counts.get(f"{person}-1", 0) for person in TWO_PERIODS
        )
        return {"together": float(together)}

    assert bootstrap(table(), periods_drawn_together, 200) == {"together": [1.0, 1.0]}


def test_the_event_bootstrap_runs_on_persons_with_several_periods():
    frame = table()
    intervals = bootstrap_with_events(
        frame, frame["label"].to_numpy(), frame["p"].to_numpy(), 0.2, 15, 50
    )
    assert intervals["event_sensitivity"] == [1.0, 1.0]


def test_the_calibration_split_keeps_the_periods_of_one_person_together():
    frame = table()
    persons = frame["patient_id"].map(person_of)
    for seed in range(20):
        _, validation = split_patients(frame["patient_id"], seed=seed)
        for person in TWO_PERIODS:
            side = validation[(persons == person).to_numpy()]
            assert side.all() or not side.any()
