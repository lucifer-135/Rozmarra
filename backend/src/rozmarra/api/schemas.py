"""Request and response shapes for the Rozmarra API."""

from __future__ import annotations

from datetime import date, time

from pydantic import BaseModel

from rozmarra.risk.idf_dar import (
    AcuteComplications,
    FastingExperience,
    Hypoglycaemia,
    Macrovascular,
    PhysicalLabour,
    Pregnancy,
    SelfMonitoring,
)


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    message: str


class ConfigResponse(BaseModel):
    mode: str
    version: str


class FastInput(BaseModel):
    template_id: str
    date: date
    note: str = ""


class ScheduledDoseInput(BaseModel):
    time: time
    dose: float


class MedicineStatementInput(BaseModel):
    name: str
    schedule: list[ScheduledDoseInput]


class PatientInput(BaseModel):
    given_name: str
    family_name: str
    given_name_hi: str | None = None
    family_name_hi: str | None = None
    sex: str
    birth_date: date
    city: str
    language: str = "en"
    fast_word: str | None = None
    fasts_kept: list[str] = []
    occupation: str = ""
    diagnosis_date: date
    hba1c_percent: float
    fasting_glucose_mg_dl: float
    fasting_insulin_uu_ml: float | None = None
    creatinine_mg_dl: float | None = None
    egfr: float
    weight_kg: float
    height_cm: float
    systolic_bp: int
    diastolic_bp: int
    resting_heart_rate: int
    hypertension: bool = False
    chronic_kidney_disease: bool = False
    heart_disease: str = Macrovascular.NONE.value
    medicines: list[MedicineStatementInput] = []
    cyp2c9: str | None = None
    hypoglycaemia: str = Hypoglycaemia.NONE.value
    self_monitoring: str = SelfMonitoring.AS_NEEDED.value
    physical_labour: str = PhysicalLabour.NONE.value
    frail_or_impaired_cognition: bool = False
    support_at_home: bool = True
    previous_fasting: str = FastingExperience.NEUTRAL_OR_POSITIVE.value
    acute_complications: str = AcuteComplications.NONE.value
    pregnancy: str = Pregnancy.NOT_PREGNANT.value
    fast: FastInput


class IdfDarItemResponse(BaseModel):
    key: str
    label: str
    points: float | None
    max_points: float
    detail: str
    code: str
    params: dict[str, float | int | str] = {}


class IdfDarResponse(BaseModel):
    patient_id: str
    total: float
    category: str
    range: list[float]
    missing: list[str]
    items: list[IdfDarItemResponse]
    note: str | None = None


class CautionReasonResponse(BaseModel):
    code: str
    text: str
    params: dict[str, float | int | str] = {}


class DehydrationCautionResponse(BaseModel):
    code: str
    title: str
    message: str
    params: dict[str, float | int | str] = {}
    reasons: list[str]
    reason_items: list[CautionReasonResponse]
