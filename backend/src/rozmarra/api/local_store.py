"""SQLite storage for local patients entered by the doctor.

Records and their saved plans live in data/local/patients.sqlite (or under
ROZMARRA_LOCAL_DIR) and stay out of version control.
"""

from __future__ import annotations

import os
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path

from rozmarra.api.store import (
    approve_in,
    ensure_plans_table,
    plan_status_for,
    read_plans_for,
    save_draft_in,
)
from rozmarra.config import LOCAL_DIR
from rozmarra.ehr.records import PatientRecord
from rozmarra.fasting.plan import FastingPlan, PlanStatus
from rozmarra.fasting.templates import build_plan

LOCAL_PATIENTS_FILE = LOCAL_DIR / "patients.sqlite"


@dataclass(frozen=True)
class PlannedFast:
    """The planned fast stored for a local patient."""

    template_id: str
    date: date
    note: str = ""


class LocalStore:
    def __init__(self, path: Path | None = None):
        self._path = path
        self._ready_paths: set[Path] = set()

    def db_path(self) -> Path:
        if self._path is not None:
            return self._path
        override = os.environ.get("ROZMARRA_LOCAL_DIR")
        if override:
            return Path(override).resolve() / "patients.sqlite"
        return LOCAL_PATIENTS_FILE

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        path = self.db_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(path)
        try:
            with connection:
                if path not in self._ready_paths or not path.exists():
                    connection.execute(
                        "CREATE TABLE IF NOT EXISTS sequences ("
                        "name TEXT PRIMARY KEY, value INTEGER NOT NULL)"
                    )
                    connection.execute(
                        "CREATE TABLE IF NOT EXISTS patients ("
                        "patient_id TEXT PRIMARY KEY, record TEXT NOT NULL, "
                        "fast_template_id TEXT NOT NULL, fast_date TEXT NOT NULL, "
                        "fast_note TEXT NOT NULL, created_at TEXT NOT NULL, "
                        "updated_at TEXT NOT NULL)"
                    )
                    ensure_plans_table(connection)
                    self._ready_paths.add(path)
                yield connection
        finally:
            connection.close()

    def has_patient(self, patient_id: str) -> bool:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT 1 FROM patients WHERE patient_id = ?", (patient_id,)
            ).fetchone()
        return row is not None

    def list_patients(self) -> list[tuple[PatientRecord, PlannedFast]]:
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT record, fast_template_id, fast_date, fast_note "
                "FROM patients ORDER BY patient_id"
            ).fetchall()
        return [
            (
                PatientRecord.model_validate_json(record_json),
                PlannedFast(template_id, date.fromisoformat(fast_date), fast_note),
            )
            for record_json, template_id, fast_date, fast_note in rows
        ]

    def get(self, patient_id: str) -> tuple[PatientRecord, PlannedFast]:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT record, fast_template_id, fast_date, fast_note "
                "FROM patients WHERE patient_id = ?",
                (patient_id,),
            ).fetchone()
        if row is None:
            raise KeyError(patient_id)
        record_json, template_id, fast_date, fast_note = row
        return (
            PatientRecord.model_validate_json(record_json),
            PlannedFast(template_id, date.fromisoformat(fast_date), fast_note),
        )

    def record(self, patient_id: str) -> PatientRecord:
        return self.get(patient_id)[0]

    def fast(self, patient_id: str) -> PlannedFast:
        return self.get(patient_id)[1]

    def create(self, record: PatientRecord, fast: PlannedFast) -> PatientRecord:
        now = datetime.now().isoformat(timespec="seconds")
        with self._connect() as connection:
            connection.execute(
                "INSERT OR IGNORE INTO sequences (name, value) VALUES ('local_patient', 0)"
            )
            connection.execute(
                "UPDATE sequences SET value = value + 1 WHERE name = 'local_patient'"
            )
            seq = connection.execute(
                "SELECT value FROM sequences WHERE name = 'local_patient'"
            ).fetchone()[0]
            patient_id = f"LP-{seq:04d}"
            stored = record.model_copy(update={"patient_id": patient_id, "source": "local"})
            connection.execute(
                "INSERT INTO patients VALUES (?, ?, ?, ?, ?, ?, ?)",
                (
                    patient_id,
                    stored.model_dump_json(),
                    fast.template_id,
                    fast.date.isoformat(),
                    fast.note,
                    now,
                    now,
                ),
            )
        return stored

    def update(self, patient_id: str, record: PatientRecord, fast: PlannedFast) -> PatientRecord:
        now = datetime.now().isoformat(timespec="seconds")
        stored = record.model_copy(update={"patient_id": patient_id, "source": "local"})
        with self._connect() as connection:
            cursor = connection.execute(
                "UPDATE patients SET record = ?, fast_template_id = ?, fast_date = ?, "
                "fast_note = ?, updated_at = ? WHERE patient_id = ?",
                (
                    stored.model_dump_json(),
                    fast.template_id,
                    fast.date.isoformat(),
                    fast.note,
                    now,
                    patient_id,
                ),
            )
            if cursor.rowcount == 0:
                raise KeyError(patient_id)
        return stored

    def delete(self, patient_id: str) -> None:
        with self._connect() as connection:
            connection.execute("DELETE FROM plans WHERE patient_id = ?", (patient_id,))
            cursor = connection.execute("DELETE FROM patients WHERE patient_id = ?", (patient_id,))
            if cursor.rowcount == 0:
                raise KeyError(patient_id)

    def default_plan(self, patient_id: str) -> FastingPlan:
        record, fast = self.get(patient_id)
        return build_plan(
            fast.template_id, patient_id, fast.date, record.city, record.usual_doses()
        )

    def saved_plans(self, patient_id: str) -> dict[str, FastingPlan]:
        with self._connect() as connection:
            return read_plans_for(connection, patient_id)

    def saved_plan(self, patient_id: str, plan_id: str) -> FastingPlan | None:
        return self.saved_plans(patient_id).get(plan_id)

    def approved_plan(self, patient_id: str, plan_id: str) -> FastingPlan | None:
        plan = self.saved_plan(patient_id, plan_id)
        return plan if plan is not None and plan.status is PlanStatus.APPROVED else None

    def save_draft(self, patient_id: str, plan_id: str, plan: FastingPlan) -> FastingPlan:
        with self._connect() as connection:
            return save_draft_in(connection, patient_id, plan_id, plan)

    def approve(
        self, patient_id: str, plan_id: str, plan: FastingPlan, doctor: str, contact: str = ""
    ) -> FastingPlan:
        with self._connect() as connection:
            return approve_in(connection, patient_id, plan_id, plan, doctor, contact)

    def plan_status(self, patient_id: str) -> str:
        return plan_status_for(self.saved_plans(patient_id))


LOCAL_STORE = LocalStore()
