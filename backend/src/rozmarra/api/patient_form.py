"""Form options, validation and round-trip mapping for local patient records."""

from __future__ import annotations

from datetime import date

from fastapi import HTTPException

from rozmarra.api.local_store import PlannedFast
from rozmarra.api.schemas import PatientInput
from rozmarra.ehr.records import (
    CYP2C9_ALLELE_SCORES,
    MedicineStatement,
    PatientRecord,
    ScheduledDose,
)
from rozmarra.fasting.calendar import CITIES
from rozmarra.fasting.templates import TEMPLATES, TEMPLATES_BY_ID
from rozmarra.medicines import MEDICINES, NON_DIABETES_CLASSES, MedicineClass, get_medicine
from rozmarra.risk.idf_dar import (
    AcuteComplications,
    FastingExperience,
    Hypoglycaemia,
    Macrovascular,
    PhysicalLabour,
    Pregnancy,
    SelfMonitoring,
)
from rozmarra.twin.model import I_B_DEFAULT

MEDICINE_CLASS_LABELS = {
    MedicineClass.SULFONYLUREA: "Sulfonylurea",
    MedicineClass.GLINIDE: "Glinide",
    MedicineClass.BIGUANIDE: "Biguanide (metformin)",
    MedicineClass.DPP4_INHIBITOR: "DPP-4 inhibitor",
    MedicineClass.SGLT2_INHIBITOR: "SGLT2 inhibitor",
    MedicineClass.ALPHA_GLUCOSIDASE_INHIBITOR: "Alpha-glucosidase inhibitor",
    MedicineClass.THIAZOLIDINEDIONE: "Thiazolidinedione",
    MedicineClass.GLP1_AGONIST: "GLP-1 receptor agonist",
    MedicineClass.BASAL_INSULIN: "Basal insulin",
    MedicineClass.PREMIXED_INSULIN: "Premixed insulin",
    MedicineClass.RAPID_INSULIN: "Rapid-acting insulin",
    MedicineClass.REGULAR_INSULIN: "Regular human insulin",
    MedicineClass.DIURETIC: "Diuretic",
    MedicineClass.BETA_BLOCKER: "Beta-blocker",
    MedicineClass.OTHER: "Other medicine",
}

ALLOWED_MEDICINE_TIMES = [f"{hour:02d}:{minute:02d}" for hour in range(24) for minute in (0, 30)]

FAST_WORDS = [
    {"value": "व्रत", "label": "Vrat (व्रत)"},
    {"value": "उपवास", "label": "Upvas (उपवास)"},
    {"value": "रोज़ा", "label": "Roza (रोज़ा)"},
]

ENUM_OPTIONS = {
    "sex": [
        {"value": "female", "label": "Female"},
        {"value": "male", "label": "Male"},
    ],
    "language": [
        {"value": "en", "label": "English"},
        {"value": "hi", "label": "Hindi"},
    ],
    "cyp2c9": [
        {"value": "*1/*1", "label": "*1/*1 (usual enzyme activity)"},
        {"value": "*1/*2", "label": "*1/*2 (slightly reduced activity)"},
        {"value": "*1/*3", "label": "*1/*3 (reduced activity)"},
        {"value": "*2/*2", "label": "*2/*2 (reduced activity)"},
        {"value": "*2/*3", "label": "*2/*3 (low activity)"},
        {"value": "*3/*3", "label": "*3/*3 (very low activity)"},
    ],
    "heart_disease": [
        {"value": Macrovascular.NONE.value, "label": "No heart or blood vessel disease"},
        {"value": Macrovascular.STABLE.value, "label": "Stable heart or blood vessel disease"},
        {"value": Macrovascular.UNSTABLE.value, "label": "Unstable heart or blood vessel disease"},
    ],
    "hypoglycaemia": [
        {"value": Hypoglycaemia.NONE.value, "label": "No episodes of low blood sugar"},
        {
            "value": Hypoglycaemia.LESS_THAN_WEEKLY.value,
            "label": "Episodes of low blood sugar less than once a week",
        },
        {
            "value": Hypoglycaemia.SEVERAL_PER_WEEK.value,
            "label": "Several episodes of low blood sugar a week",
        },
        {
            "value": Hypoglycaemia.RECENT_SEVERE.value,
            "label": "A recent severe episode of low blood sugar",
        },
        {"value": Hypoglycaemia.UNAWARE.value, "label": "Unaware of low blood sugar"},
    ],
    "self_monitoring": [
        {
            "value": SelfMonitoring.AS_NEEDED.value,
            "label": "Self-monitoring is done as needed",
        },
        {
            "value": SelfMonitoring.LESS_THAN_NEEDED.value,
            "label": "Self-monitoring is done less often than needed",
        },
        {
            "value": SelfMonitoring.NEEDED_NOT_DONE.value,
            "label": "Self-monitoring is needed but not done",
        },
    ],
    "physical_labour": [
        {"value": PhysicalLabour.NONE.value, "label": "No intense physical work"},
        {"value": PhysicalLabour.MODERATE.value, "label": "Physical work of moderate intensity"},
        {"value": PhysicalLabour.HIGH.value, "label": "Physical work of high intensity"},
    ],
    "previous_fasting": [
        {
            "value": FastingExperience.NEUTRAL_OR_POSITIVE.value,
            "label": "Previous fasting experience was neutral or positive",
        },
        {
            "value": FastingExperience.NEGATIVE.value,
            "label": "Previous fasting experience was overall negative",
        },
    ],
    "acute_complications": [
        {"value": AcuteComplications.NONE.value, "label": "No DKA or HHS in the last 12 months"},
        {
            "value": AcuteComplications.LAST_12_MONTHS.value,
            "label": "DKA or HHS in the last 12 months",
        },
        {
            "value": AcuteComplications.LAST_6_MONTHS.value,
            "label": "DKA or HHS in the last 6 months",
        },
        {
            "value": AcuteComplications.LAST_3_MONTHS.value,
            "label": "DKA or HHS in the last 3 months",
        },
    ],
    "pregnancy": [
        {"value": Pregnancy.NOT_PREGNANT.value, "label": "Not pregnant"},
        {
            "value": Pregnancy.WITHIN_TARGETS.value,
            "label": "Pregnant, with glucose within targets",
        },
        {
            "value": Pregnancy.NOT_WITHIN_TARGETS.value,
            "label": "Pregnant, with glucose not within targets",
        },
    ],
}


def patient_form_options() -> dict:
    return {
        "templates": [
            {
                "id": t.id,
                "name": t.name,
                "short_name": t.short_name,
                "name_hi": t.name_hi,
                "word_hi": t.word_hi,
                "fast_type": t.fast_type.value,
                "water_allowed": t.water_allowed,
            }
            for t in TEMPLATES
        ],
        "medicines": [
            {
                "name": m.name,
                "display_name": m.display_name,
                "display_name_hi": m.display_name_hi,
                "medicine_class": m.medicine_class.value,
                "medicine_class_label": MEDICINE_CLASS_LABELS[m.medicine_class],
                "for_diabetes": m.medicine_class not in NON_DIABETES_CLASSES,
                "unit": m.unit,
                "standard_dose": m.standard_dose,
                "usual_dose": m.standard_dose,
                "max_single_dose": m.max_single_dose,
                "allowed_times": list(ALLOWED_MEDICINE_TIMES),
            }
            for m in sorted(MEDICINES.values(), key=lambda m: m.display_name)
        ],
        "cities": list(CITIES),
        "fast_words": FAST_WORDS,
        "enums": ENUM_OPTIONS,
    }


def _creatinine_from_egfr(egfr: float, age: int, sex: str) -> float:
    """Invert the CKD-EPI 2021 creatinine equation when serum creatinine is omitted."""
    kappa, alpha, factor = (0.7, -0.241, 1.012) if sex == "female" else (0.9, -0.302, 1.0)

    def ckd_epi(scr: float) -> float:
        ratio = scr / kappa
        return 142 * min(ratio, 1) ** alpha * max(ratio, 1) ** -1.2 * 0.9938**age * factor

    low, high = 0.2, 10.0
    for _ in range(60):
        middle = (low + high) / 2
        if ckd_epi(middle) > egfr:
            low = middle
        else:
            high = middle
    return round((low + high) / 2, 2)


def _age_on(birth_date: date, day: date) -> int:
    before_birthday = (day.month, day.day) < (birth_date.month, birth_date.day)
    return day.year - birth_date.year - before_birthday


def _enum_or_problem(enum_cls, value: str, field_label: str, problems: list[str]):
    try:
        return enum_cls(value)
    except ValueError:
        allowed = ", ".join(item.value for item in enum_cls)
        problems.append(f'The {field_label} value "{value}" is not valid. Please use: {allowed}.')
        return None


def build_patient_record(
    payload: PatientInput, patient_id: str = "LP-0000"
) -> tuple[PatientRecord, PlannedFast]:
    problems: list[str] = []
    given_name = payload.given_name.strip()
    family_name = payload.family_name.strip()
    if not given_name:
        problems.append("Please enter the patient's given name.")
    if not family_name:
        problems.append("Please enter the patient's family name.")
    if payload.sex not in {"female", "male"}:
        problems.append("The sex must be either female or male.")
    if payload.language not in {"en", "hi"}:
        problems.append("The preferred language must be either en or hi.")
    if payload.city not in CITIES:
        problems.append("The selected city is not supported. Please choose a city from the list.")
    if payload.fast.template_id not in TEMPLATES_BY_ID:
        problems.append(f'The fasting template "{payload.fast.template_id}" is not known.')
    for template_id in payload.fasts_kept:
        if template_id not in TEMPLATES_BY_ID:
            problems.append(f'The fasting template "{template_id}" is not known.')

    age = _age_on(payload.birth_date, payload.fast.date)
    if payload.birth_date >= payload.fast.date or age < 18:
        problems.append("The patient must be at least 18 years old on the date of the fast.")
    elif age > 120:
        problems.append("The birth date gives an age above 120 years. Please check the birth date.")
    if payload.diagnosis_date < payload.birth_date:
        problems.append("The diagnosis date cannot be earlier than the birth date.")
    elif payload.diagnosis_date > payload.fast.date:
        problems.append("The diagnosis date cannot be later than the date of the fast.")

    if not 4.0 <= payload.hba1c_percent <= 20.0:
        problems.append("The HbA1c must be between 4 and 20%.")
    if not 40.0 <= payload.fasting_glucose_mg_dl <= 500.0:
        problems.append("The fasting glucose must be between 40 and 500 mg/dL.")
    if (
        payload.fasting_insulin_uu_ml is not None
        and not 1.0 <= payload.fasting_insulin_uu_ml <= 100.0
    ):
        problems.append("The fasting insulin must be between 1 and 100 µU/mL.")
    if not 5.0 <= payload.egfr <= 150.0:
        problems.append("The eGFR must be between 5 and 150 mL/min/1.73 m².")
    if payload.creatinine_mg_dl is not None and not 0.2 <= payload.creatinine_mg_dl <= 15.0:
        problems.append("The serum creatinine must be between 0.2 and 15 mg/dL.")
    if not 25.0 <= payload.weight_kg <= 250.0:
        problems.append("The body weight must be between 25 and 250 kg.")
    if not 100.0 <= payload.height_cm <= 230.0:
        problems.append("The height must be between 100 and 230 cm.")
    if not 60 <= payload.systolic_bp <= 260:
        problems.append("The systolic blood pressure must be between 60 and 260 mm Hg.")
    if not 30 <= payload.diastolic_bp <= 160:
        problems.append("The diastolic blood pressure must be between 30 and 160 mm Hg.")
    elif payload.diastolic_bp >= payload.systolic_bp:
        problems.append(
            "The diastolic blood pressure must be lower than the systolic blood pressure."
        )
    if not 30 <= payload.resting_heart_rate <= 180:
        problems.append("The resting heart rate must be between 30 and 180 beats per minute.")

    cyp2c9 = payload.cyp2c9.strip() if payload.cyp2c9 else "*1/*1"
    alleles = cyp2c9.split("/")
    if len(alleles) != 2 or any(allele not in CYP2C9_ALLELE_SCORES for allele in alleles):
        problems.append(
            "The CYP2C9 genotype must be a pair of *1, *2 or *3 alleles, such as *1/*1."
        )

    heart_disease = _enum_or_problem(
        Macrovascular, payload.heart_disease, "heart disease", problems
    )
    hypoglycaemia = _enum_or_problem(
        Hypoglycaemia, payload.hypoglycaemia, "low blood sugar history", problems
    )
    self_monitoring = _enum_or_problem(
        SelfMonitoring, payload.self_monitoring, "self-monitoring", problems
    )
    physical_labour = _enum_or_problem(
        PhysicalLabour, payload.physical_labour, "physical work", problems
    )
    previous_fasting = _enum_or_problem(
        FastingExperience, payload.previous_fasting, "previous fasting experience", problems
    )
    acute_complications = _enum_or_problem(
        AcuteComplications, payload.acute_complications, "acute complications", problems
    )
    pregnancy = _enum_or_problem(Pregnancy, payload.pregnancy, "pregnancy", problems)

    medicines: list[MedicineStatement] = []
    for item in payload.medicines:
        try:
            medicine = get_medicine(item.name)
        except KeyError:
            problems.append(f'Rozmarra does not know the medicine "{item.name}".')
            continue
        if not item.schedule:
            problems.append(f"Please add at least one scheduled dose for {medicine.display_name}.")
            continue
        valid_schedule: list[ScheduledDose] = []
        for dose_item in item.schedule:
            if dose_item.dose <= 0:
                problems.append(
                    f"The dose of {medicine.display_name} must be above 0 {medicine.unit}."
                )
            elif dose_item.dose > medicine.max_single_dose:
                problems.append(
                    f"The dose of {medicine.display_name} ({dose_item.dose:g} {medicine.unit}) "
                    "is above the largest single dose that Rozmarra accepts "
                    f"({medicine.max_single_dose:g} {medicine.unit})."
                )
            else:
                valid_schedule.append(ScheduledDose(time=dose_item.time, dose=dose_item.dose))
        if valid_schedule:
            medicines.append(MedicineStatement(name=item.name, schedule=valid_schedule))

    if problems:
        raise HTTPException(status_code=422, detail=" ".join(problems))

    template = TEMPLATES_BY_ID[payload.fast.template_id]
    fast_word = (payload.fast_word or "").strip() or template.word_hi
    fasts_kept = list(payload.fasts_kept) or [template.id]
    fasting_insulin = (
        I_B_DEFAULT
        if payload.fasting_insulin_uu_ml is None
        else float(payload.fasting_insulin_uu_ml)
    )
    creatinine = (
        _creatinine_from_egfr(payload.egfr, age, payload.sex)
        if payload.creatinine_mg_dl is None
        else float(payload.creatinine_mg_dl)
    )
    record = PatientRecord(
        patient_id=patient_id,
        source="local",
        record_date=date.today(),
        given_name=given_name,
        family_name=family_name,
        given_name_hi=payload.given_name_hi.strip() if payload.given_name_hi else None,
        family_name_hi=payload.family_name_hi.strip() if payload.family_name_hi else None,
        sex=payload.sex,
        birth_date=payload.birth_date,
        city=payload.city,
        language=payload.language,
        fast_word=fast_word,
        fasts_kept=fasts_kept,
        occupation=payload.occupation.strip() or "Not recorded",
        diagnosis_date=payload.diagnosis_date,
        hba1c_percent=payload.hba1c_percent,
        fasting_glucose_mg_dl=payload.fasting_glucose_mg_dl,
        fasting_insulin_uu_ml=fasting_insulin,
        creatinine_mg_dl=creatinine,
        egfr=payload.egfr,
        weight_kg=payload.weight_kg,
        height_cm=payload.height_cm,
        systolic_bp=payload.systolic_bp,
        diastolic_bp=payload.diastolic_bp,
        resting_heart_rate=payload.resting_heart_rate,
        hypertension=payload.hypertension,
        chronic_kidney_disease=payload.chronic_kidney_disease,
        heart_disease=heart_disease,
        medicines=medicines,
        cyp2c9=cyp2c9,
        hypoglycaemia=hypoglycaemia,
        self_monitoring=self_monitoring,
        physical_labour=physical_labour,
        frail_or_impaired_cognition=payload.frail_or_impaired_cognition,
        support_at_home=payload.support_at_home,
        previous_fasting=previous_fasting,
        acute_complications=acute_complications,
        pregnancy=pregnancy,
    )
    fast = PlannedFast(
        template_id=payload.fast.template_id,
        date=payload.fast.date,
        note=payload.fast.note.strip(),
    )
    return record, fast


def patient_input_from_record(record: PatientRecord, fast: PlannedFast) -> dict:
    """Return a local patient's stored data in the PatientInput shape for the edit form."""
    return {
        "given_name": record.given_name,
        "family_name": record.family_name,
        "given_name_hi": record.given_name_hi,
        "family_name_hi": record.family_name_hi,
        "sex": record.sex,
        "birth_date": record.birth_date.isoformat(),
        "city": record.city,
        "language": record.language,
        "fast_word": record.fast_word,
        "fasts_kept": list(record.fasts_kept),
        "occupation": record.occupation,
        "diagnosis_date": record.diagnosis_date.isoformat(),
        "hba1c_percent": record.hba1c_percent,
        "fasting_glucose_mg_dl": record.fasting_glucose_mg_dl,
        "fasting_insulin_uu_ml": record.fasting_insulin_uu_ml,
        "creatinine_mg_dl": record.creatinine_mg_dl,
        "egfr": record.egfr,
        "weight_kg": record.weight_kg,
        "height_cm": record.height_cm,
        "systolic_bp": record.systolic_bp,
        "diastolic_bp": record.diastolic_bp,
        "resting_heart_rate": record.resting_heart_rate,
        "hypertension": record.hypertension,
        "chronic_kidney_disease": record.chronic_kidney_disease,
        "heart_disease": record.heart_disease.value,
        "medicines": [
            {
                "name": m.name,
                "schedule": [
                    {"time": s.time.strftime("%H:%M"), "dose": s.dose} for s in m.schedule
                ],
            }
            for m in record.medicines
        ],
        "cyp2c9": record.cyp2c9,
        "hypoglycaemia": record.hypoglycaemia.value,
        "self_monitoring": record.self_monitoring.value,
        "physical_labour": record.physical_labour.value,
        "frail_or_impaired_cognition": record.frail_or_impaired_cognition,
        "support_at_home": record.support_at_home,
        "previous_fasting": record.previous_fasting.value,
        "acute_complications": record.acute_complications.value,
        "pregnancy": record.pregnancy.value,
        "fast": {
            "template_id": fast.template_id,
            "date": fast.date.isoformat(),
            "note": fast.note,
        },
    }
