import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ChevronDown,
  Circle,
  CircleAlert,
  CircleCheck,
  LoaderCircle,
  Plus,
  ShieldAlert,
  Trash2,
  UserX,
} from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  ApiError,
  createPatient,
  fetchPatientFormOptions,
  fetchPatientRecord,
  fetchPatients,
  updatePatient,
} from '@/api/client'
import type { PatientFormOptions, PatientInput, PatientMedicineInput } from '@/api/types'
import { PageHeader } from '@/components/LearnMore'
import { EmptyNotice } from '@/components/EmptyNotice'
import { LoadError, Loading } from '@/components/QueryState'
import { Section } from '@/components/Section'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { WrappingSelect } from '@/components/ui/select'
import { formatDate, formatNumber, formatTime, toDate } from '@/lib/format'
import { usePageTitle, usePatientName } from '@/lib/hooks'
import { showToast } from '@/lib/toast'
import { GuardedLink, useUnsavedChangesGuard } from '@/lib/unsavedChanges'
import { cn, NATIVE_SELECT } from '@/lib/utils'

interface MedicineRow {
  key: string
  name: string
  dose: string
  time: string
}

interface FormValues {
  given_name: string
  family_name: string
  given_name_hi: string
  family_name_hi: string
  sex: string
  birth_date: string
  city: string
  language: string
  occupation: string
  fast_template_id: string
  fast_date: string
  fast_word: string
  fast_note: string
  fasts_kept: string[]
  diagnosis_date: string
  hba1c_percent: string
  fasting_glucose_mg_dl: string
  fasting_insulin_uu_ml: string
  egfr: string
  creatinine_mg_dl: string
  weight_kg: string
  height_cm: string
  systolic_bp: string
  diastolic_bp: string
  resting_heart_rate: string
  cyp2c9: string
  hypertension: boolean
  chronic_kidney_disease: boolean
  frail_or_impaired_cognition: boolean
  support_at_home: boolean
  heart_disease: string
  hypoglycaemia: string
  self_monitoring: string
  physical_labour: string
  previous_fasting: string
  acute_complications: string
  pregnancy: string
  medicines: MedicineRow[]
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const parsed = toDate(value)
  return parsed.getFullYear() === y && parsed.getMonth() === m - 1 && parsed.getDate() === d
}

function todayIso(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function ageOn(birthDate: string, targetDate: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number)
  const [ty, tm, td] = targetDate.split('-').map(Number)
  const before = tm < bm || (tm === bm && td < bd)
  return ty - by - (before ? 1 : 0)
}

const OPTIONAL_DETAIL_FIELDS = new Set([
  'given_name_hi',
  'family_name_hi',
  'occupation',
  'fast_word',
  'fast_note',
  'fasts_kept',
  'fasting_insulin_uu_ml',
  'creatinine_mg_dl',
  'cyp2c9',
])

const FORM_SECTIONS = ['identification', 'fast', 'healthRecord', 'medicines', 'riskFactors'] as const
type FormSection = (typeof FORM_SECTIONS)[number]

const SECTION_BY_FIELD: Record<string, FormSection> = {
  given_name: 'identification',
  family_name: 'identification',
  sex: 'identification',
  birth_date: 'identification',
  city: 'identification',
  language: 'identification',
  fast_template_id: 'fast',
  fast_date: 'fast',
  heart_disease: 'riskFactors',
  hypoglycaemia: 'riskFactors',
  self_monitoring: 'riskFactors',
  physical_labour: 'riskFactors',
  previous_fasting: 'riskFactors',
  acute_complications: 'riskFactors',
  pregnancy: 'riskFactors',
}

/** The section that shows a field. The optional details have no entry in the list of sections. */
function sectionOfField(field: string): FormSection | null {
  if (OPTIONAL_DETAIL_FIELDS.has(field)) return null
  if (field.startsWith('medicine_dose_')) return 'medicines'
  return SECTION_BY_FIELD[field] ?? 'healthRecord'
}

function defaultFormValues(options: PatientFormOptions): FormValues {
  return {
    given_name: '',
    family_name: '',
    given_name_hi: '',
    family_name_hi: '',
    sex: '',
    birth_date: '',
    city: '',
    language: options.enums.language[0]?.value ?? 'en',
    occupation: '',
    fast_template_id: '',
    fast_date: '',
    fast_word: '',
    fast_note: '',
    fasts_kept: [],
    diagnosis_date: '',
    hba1c_percent: '',
    fasting_glucose_mg_dl: '',
    fasting_insulin_uu_ml: '',
    egfr: '',
    creatinine_mg_dl: '',
    weight_kg: '',
    height_cm: '',
    systolic_bp: '',
    diastolic_bp: '',
    resting_heart_rate: '',
    cyp2c9: '',
    hypertension: false,
    chronic_kidney_disease: false,
    frail_or_impaired_cognition: false,
    support_at_home: false,
    heart_disease: '',
    hypoglycaemia: '',
    self_monitoring: '',
    physical_labour: '',
    previous_fasting: '',
    acute_complications: '',
    pregnancy: '',
    medicines: [],
  }
}

function valuesFromRecord(record: PatientInput): FormValues {
  const rows: MedicineRow[] = []
  record.medicines.forEach((med, medIndex) => {
    med.schedule.forEach((slot, slotIndex) => {
      rows.push({
        key: `med-${medIndex}-${slotIndex}`,
        name: med.name,
        dose: String(slot.dose),
        time: slot.time.slice(0, 5),
      })
    })
  })
  return {
    given_name: record.given_name,
    family_name: record.family_name,
    given_name_hi: record.given_name_hi ?? '',
    family_name_hi: record.family_name_hi ?? '',
    sex: record.sex,
    birth_date: record.birth_date,
    city: record.city,
    language: record.language,
    occupation: record.occupation === 'Not recorded' ? '' : record.occupation,
    fast_template_id: record.fast.template_id,
    fast_date: record.fast.date,
    fast_word: record.fast_word ?? '',
    fast_note: record.fast.note ?? '',
    fasts_kept: record.fasts_kept,
    diagnosis_date: record.diagnosis_date,
    hba1c_percent: String(record.hba1c_percent),
    fasting_glucose_mg_dl: String(record.fasting_glucose_mg_dl),
    fasting_insulin_uu_ml:
      record.fasting_insulin_uu_ml == null ? '' : String(record.fasting_insulin_uu_ml),
    egfr: String(record.egfr),
    creatinine_mg_dl: record.creatinine_mg_dl == null ? '' : String(record.creatinine_mg_dl),
    weight_kg: String(record.weight_kg),
    height_cm: String(record.height_cm),
    systolic_bp: String(record.systolic_bp),
    diastolic_bp: String(record.diastolic_bp),
    resting_heart_rate: String(record.resting_heart_rate),
    cyp2c9: record.cyp2c9 ?? '',
    hypertension: record.hypertension,
    chronic_kidney_disease: record.chronic_kidney_disease,
    frail_or_impaired_cognition: record.frail_or_impaired_cognition,
    support_at_home: record.support_at_home,
    heart_disease: record.heart_disease,
    hypoglycaemia: record.hypoglycaemia,
    self_monitoring: record.self_monitoring,
    physical_labour: record.physical_labour,
    previous_fasting: record.previous_fasting,
    acute_complications: record.acute_complications,
    pregnancy: record.pregnancy,
    medicines: rows,
  }
}

function buildPayload(values: FormValues): PatientInput {
  const byName = new Map<string, { time: string; dose: number }[]>()
  for (const row of values.medicines) {
    const existing = byName.get(row.name) ?? []
    existing.push({ time: row.time, dose: Number(row.dose) })
    byName.set(row.name, existing)
  }
  const medicines: PatientMedicineInput[] = Array.from(byName.entries()).map(([name, schedule]) => ({
    name,
    schedule,
  }))
  const optNum = (raw: string) => (raw.trim() === '' ? null : Number(raw))
  return {
    given_name: values.given_name.trim(),
    family_name: values.family_name.trim(),
    given_name_hi: values.given_name_hi.trim() || null,
    family_name_hi: values.family_name_hi.trim() || null,
    sex: values.sex,
    birth_date: values.birth_date,
    city: values.city,
    language: values.language,
    fast_word: values.fast_word.trim() || null,
    fasts_kept: values.fasts_kept,
    occupation: values.occupation.trim(),
    diagnosis_date: values.diagnosis_date,
    hba1c_percent: Number(values.hba1c_percent),
    fasting_glucose_mg_dl: Number(values.fasting_glucose_mg_dl),
    fasting_insulin_uu_ml: optNum(values.fasting_insulin_uu_ml),
    creatinine_mg_dl: optNum(values.creatinine_mg_dl),
    egfr: Number(values.egfr),
    weight_kg: Number(values.weight_kg),
    height_cm: Number(values.height_cm),
    systolic_bp: Math.round(Number(values.systolic_bp)),
    diastolic_bp: Math.round(Number(values.diastolic_bp)),
    resting_heart_rate: Math.round(Number(values.resting_heart_rate)),
    hypertension: values.hypertension,
    chronic_kidney_disease: values.chronic_kidney_disease,
    heart_disease: values.heart_disease,
    medicines,
    cyp2c9: values.cyp2c9 || null,
    hypoglycaemia: values.hypoglycaemia,
    self_monitoring: values.self_monitoring,
    physical_labour: values.physical_labour,
    frail_or_impaired_cognition: values.frail_or_impaired_cognition,
    support_at_home: values.support_at_home,
    previous_fasting: values.previous_fasting,
    acute_complications: values.acute_complications,
    pregnancy: values.pregnancy,
    fast: {
      template_id: values.fast_template_id,
      date: values.fast_date,
      note: values.fast_note.trim(),
    },
  }
}

function validateForm(
  values: FormValues,
  options: PatientFormOptions,
  t: (key: string, params?: Record<string, unknown>) => string,
  language: string,
): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!values.given_name.trim()) errors.given_name = t('patientForm.errors.givenNameRequired')
  if (!values.family_name.trim()) errors.family_name = t('patientForm.errors.familyNameRequired')
  if (!values.sex) errors.sex = t('patientForm.errors.sexRequired')
  if (!values.city) errors.city = t('patientForm.errors.cityRequired')
  if (!values.fast_template_id) {
    errors.fast_template_id = t('patientForm.errors.fastTemplateRequired')
  }
  if (!values.birth_date) errors.birth_date = t('patientForm.errors.birthDateRequired')
  if (!values.fast_date) errors.fast_date = t('patientForm.errors.fastDateRequired')
  if (values.birth_date && values.fast_date) {
    const age = ageOn(values.birth_date, values.fast_date)
    if (values.birth_date >= values.fast_date || age < 18) {
      errors.birth_date = t('patientForm.errors.ageTooYoung')
    } else if (age > 120) {
      errors.birth_date = t('patientForm.errors.ageTooOld')
    }
  }
  if (!values.diagnosis_date) {
    errors.diagnosis_date = t('patientForm.errors.diagnosisDateRequired')
  } else {
    if (values.birth_date && values.diagnosis_date < values.birth_date) {
      errors.diagnosis_date = t('patientForm.errors.diagnosisBeforeBirth')
    } else if (values.fast_date && values.diagnosis_date > values.fast_date) {
      errors.diagnosis_date = t('patientForm.errors.diagnosisAfterFast')
    }
  }

  const checkRange = (
    field: keyof FormValues,
    min: number,
    max: number,
    errorKey: string,
    optional = false,
  ) => {
    const raw = String(values[field]).trim()
    if (optional && raw === '') return
    const num = Number(raw)
    if (raw === '' || !Number.isFinite(num) || num < min || num > max) {
      errors[field] = t(errorKey)
    }
  }

  checkRange('hba1c_percent', 4, 20, 'patientForm.errors.hba1cRange')
  checkRange('fasting_glucose_mg_dl', 40, 500, 'patientForm.errors.fastingGlucoseRange')
  checkRange('fasting_insulin_uu_ml', 1, 100, 'patientForm.errors.fastingInsulinRange', true)
  checkRange('egfr', 5, 150, 'patientForm.errors.egfrRange')
  checkRange('creatinine_mg_dl', 0.2, 15, 'patientForm.errors.creatinineRange', true)
  checkRange('weight_kg', 25, 250, 'patientForm.errors.weightRange')
  checkRange('height_cm', 100, 230, 'patientForm.errors.heightRange')
  checkRange('systolic_bp', 60, 260, 'patientForm.errors.systolicRange')
  checkRange('diastolic_bp', 30, 160, 'patientForm.errors.diastolicRange')
  if (
    !errors.systolic_bp &&
    !errors.diastolic_bp &&
    Number(values.diastolic_bp) >= Number(values.systolic_bp)
  ) {
    errors.diastolic_bp = t('patientForm.errors.diastolicAboveSystolic')
  }
  checkRange('resting_heart_rate', 30, 180, 'patientForm.errors.heartRateRange')

  if (!values.heart_disease) errors.heart_disease = t('patientForm.errors.heartDiseaseRequired')
  if (!values.hypoglycaemia) errors.hypoglycaemia = t('patientForm.errors.hypoglycaemiaRequired')
  if (!values.self_monitoring) errors.self_monitoring = t('patientForm.errors.selfMonitoringRequired')
  if (!values.physical_labour) errors.physical_labour = t('patientForm.errors.physicalLabourRequired')
  if (!values.previous_fasting) errors.previous_fasting = t('patientForm.errors.previousFastingRequired')
  if (!values.acute_complications) {
    errors.acute_complications = t('patientForm.errors.acuteComplicationsRequired')
  }
  if (!values.pregnancy) errors.pregnancy = t('patientForm.errors.pregnancyRequired')

  values.medicines.forEach((row) => {
    const med = options.medicines.find((m) => m.name === row.name)
    if (!med) return
    const name = language === 'hi' ? med.display_name_hi : med.display_name
    const unit = t(`units.${med.unit}`, { defaultValue: med.unit })
    const dose = Number(row.dose)
    if (row.dose.trim() === '' || !Number.isFinite(dose) || dose <= 0) {
      errors[`medicine_dose_${row.key}`] = t('patientForm.errors.dosePositive', { name, unit })
    } else if (dose > med.max_single_dose) {
      errors[`medicine_dose_${row.key}`] = t('patientForm.errors.doseMax', {
        name,
        max: formatNumber(med.max_single_dose, language, 1),
        unit,
      })
    }
  })

  return errors
}

const API_FIELD_PATTERNS: [RegExp, string][] = [
  [/given name/i, 'given_name'],
  [/family name/i, 'family_name'],
  [/\bsex\b/i, 'sex'],
  [/preferred language/i, 'language'],
  [/\bcity\b/i, 'city'],
  [/fasting template/i, 'fast_template_id'],
  [/18 years old|120 years|check the birth date/i, 'birth_date'],
  [/diagnosis date/i, 'diagnosis_date'],
  [/hba1c/i, 'hba1c_percent'],
  [/fasting glucose/i, 'fasting_glucose_mg_dl'],
  [/fasting insulin/i, 'fasting_insulin_uu_ml'],
  [/egfr/i, 'egfr'],
  [/creatinine/i, 'creatinine_mg_dl'],
  [/body weight/i, 'weight_kg'],
  [/\bheight\b/i, 'height_cm'],
  [/diastolic blood pressure/i, 'diastolic_bp'],
  [/systolic blood pressure/i, 'systolic_bp'],
  [/resting heart rate/i, 'resting_heart_rate'],
  [/cyp2c9/i, 'cyp2c9'],
  [/heart disease/i, 'heart_disease'],
  [/low blood sugar history/i, 'hypoglycaemia'],
  [/self-monitoring/i, 'self_monitoring'],
  [/physical work/i, 'physical_labour'],
  [/previous fasting experience/i, 'previous_fasting'],
  [/acute complications/i, 'acute_complications'],
  [/pregnancy/i, 'pregnancy'],
]

function mapApiErrors(
  detail: string,
  medicines: MedicineRow[],
  options: PatientFormOptions,
): { fieldErrors: Record<string, string>; generalErrors: string[] } {
  const sentences = detail
    .split(/(?<=[.?!])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const fieldErrors: Record<string, string> = {}
  const generalErrors: string[] = []
  for (const sentence of sentences) {
    const matched = API_FIELD_PATTERNS.find(([pattern]) => pattern.test(sentence))
    if (matched) {
      fieldErrors[matched[1]] = sentence
      continue
    }
    const medRow = medicines.find((row) => {
      const med = options.medicines.find((m) => m.name === row.name)
      return med && sentence.toLowerCase().includes(med.display_name.toLowerCase())
    })
    if (medRow) {
      fieldErrors[`medicine_dose_${medRow.key}`] = sentence
    } else {
      generalErrors.push(sentence)
    }
  }
  return { fieldErrors, generalErrors }
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string
  label: string
  hint?: string
  error?: string
  children: (describedBy: string | undefined) => ReactNode
}) {
  const hintId = hint ? `${id}-hint` : undefined
  const errId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errId].filter(Boolean).join(' ') || undefined
  return (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={id} className="text-base">
        {label}
      </Label>
      {children(describedBy)}
      {hint && (
        <p id={hintId} className="text-base text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={errId} role="alert" className="text-base text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

/** The sections of the form with what each one still needs, beside the form on a wide screen. */
function SectionNavigation({
  remaining,
  showErrors,
  sectionId,
}: {
  remaining: Record<FormSection, number>
  showErrors: boolean
  sectionId: (section: FormSection) => string
}) {
  const { t } = useTranslation()
  return (
    <nav
      aria-label={t('patientForm.sectionsLabel')}
      className="sticky top-[calc(var(--header-height)+1.5rem)] max-lg:hidden"
    >
      <ol role="list" className="grid gap-1 text-base">
        {FORM_SECTIONS.map((section) => {
          const count = remaining[section]
          const Icon = count === 0 ? CircleCheck : showErrors ? CircleAlert : Circle
          return (
            <li key={section}>
              <a
                href={`#${sectionId(section)}`}
                className="flex items-start gap-3 rounded-xl px-3 py-2.5 outline-none hover:bg-primary-soft focus-visible:ring-3 focus-visible:ring-ring"
                onClick={(event) => {
                  event.preventDefault()
                  const target = document.getElementById(sectionId(section))
                  target?.focus({ preventScroll: true })
                  target?.scrollIntoView?.({ block: 'start' })
                }}
              >
                <Icon
                  aria-hidden
                  className={cn(
                    'mt-0.5 size-5 shrink-0',
                    count === 0
                      ? 'text-emerald-700'
                      : showErrors
                        ? 'text-destructive'
                        : 'text-muted-foreground',
                  )}
                />
                <span className="grid">
                  <span className="font-medium">{t(`patientForm.sections.${section}`)}</span>
                  <span className="text-muted-foreground">
                    {count === 0
                      ? t('patientForm.sectionComplete')
                      : t('patientForm.sectionRemaining', { count })}
                  </span>
                </span>
              </a>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function PatientFormEditor({
  mode,
  patientId,
  patientLabel,
  options,
  initialValues,
}: {
  mode: 'create' | 'edit'
  patientId?: string
  patientLabel?: string
  options: PatientFormOptions
  initialValues: FormValues
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const formId = useId()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const nextMedKey = useRef(initialValues.medicines.length)
  const medSelectRefs = useRef<Record<string, HTMLSelectElement | null>>({})
  const addMedButtonRef = useRef<HTMLButtonElement | null>(null)
  const errorSummaryRef = useRef<HTMLDivElement | null>(null)
  const [values, setValues] = useState<FormValues>(initialValues)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [generalErrors, setGeneralErrors] = useState<string[]>([])
  const [submittedOnce, setSubmittedOnce] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [errorFocusNonce, setErrorFocusNonce] = useState(0)

  const save = useMutation({
    mutationFn: (payload: PatientInput) =>
      mode === 'edit' && patientId ? updatePatient(patientId, payload) : createPatient(payload),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['patients'] })
      if (mode === 'edit' && patientId) {
        void queryClient.invalidateQueries({ queryKey: ['patient', patientId] })
        void queryClient.invalidateQueries({ queryKey: ['patient-record', patientId] })
        void queryClient.invalidateQueries({ queryKey: ['idf-dar', patientId] })
        void queryClient.invalidateQueries({ queryKey: ['twin', patientId] })
        void queryClient.invalidateQueries({ queryKey: ['default-plan', patientId] })
        void queryClient.invalidateQueries({ queryKey: ['saved-plans', patientId] })
      }
      showToast(t('patientForm.savedToast'))
      void navigate(`/patients/${result.patient_id}`)
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        const mapped = mapApiErrors(err.message, values.medicines, options)
        setErrors((prev) => ({ ...prev, ...mapped.fieldErrors }))
        setGeneralErrors(mapped.generalErrors)
        if (Object.keys(mapped.fieldErrors).some((k) => OPTIONAL_DETAIL_FIELDS.has(k))) {
          setDetailsOpen(true)
        }
      } else {
        setGeneralErrors([t('common.errorBody')])
      }
      setErrorFocusNonce((n) => n + 1)
    },
  })

  const hasUnsavedChanges =
    !save.isSuccess && JSON.stringify(values) !== JSON.stringify(initialValues)

  useUnsavedChangesGuard(hasUnsavedChanges)

  useEffect(() => {
    if (!hasUnsavedChanges) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasUnsavedChanges])

  useEffect(() => {
    if (errorFocusNonce === 0) return
    errorSummaryRef.current?.focus()
    errorSummaryRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [errorFocusNonce])

  const setField = <K extends keyof FormValues>(field: K, value: FormValues[K]) => {
    setValues((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  const updateMedicine = (index: number, patch: Partial<MedicineRow>) => {
    const target = values.medicines[index]
    setValues((prev) => ({
      ...prev,
      medicines: prev.medicines.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    }))
    if (!target) return
    setErrors((prev) => {
      const key = `medicine_dose_${target.key}`
      if (!prev[key]) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  const addMedicineRow = () => {
    const firstMed = options.medicines.find((m) => m.for_diabetes) ?? options.medicines[0]
    if (!firstMed) return
    const key = `med-new-${nextMedKey.current++}`
    setValues((prev) => ({
      ...prev,
      medicines: [
        ...prev.medicines,
        {
          key,
          name: firstMed.name,
          dose: String(firstMed.standard_dose),
          time: firstMed.allowed_times.includes('08:00')
            ? '08:00'
            : (firstMed.allowed_times[0] ?? '08:00'),
        },
      ],
    }))
    window.setTimeout(() => medSelectRefs.current[key]?.focus(), 0)
  }

  const removeMedicineRow = (index: number) => {
    const removed = values.medicines[index]
    const remaining = values.medicines.filter((_, i) => i !== index)
    setValues((prev) => ({ ...prev, medicines: remaining }))
    if (removed) {
      setErrors((prev) => {
        const key = `medicine_dose_${removed.key}`
        if (!prev[key]) return prev
        const next = { ...prev }
        delete next[key]
        return next
      })
    }
    const targetRow = remaining[index] ?? remaining[index - 1]
    window.setTimeout(() => {
      if (targetRow) medSelectRefs.current[targetRow.key]?.focus()
      else addMedButtonRef.current?.focus()
    }, 0)
  }

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setSubmittedOnce(true)
    setGeneralErrors([])
    const validationErrors = validateForm(values, options, t, language)
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors)
      if (Object.keys(validationErrors).some((k) => OPTIONAL_DETAIL_FIELDS.has(k))) {
        setDetailsOpen(true)
      }
      setErrorFocusNonce((n) => n + 1)
      return
    }
    setErrors({})
    save.mutate(buildPayload(values))
  }

  const fieldId = (name: string) => `${formId}-${name}`

  const openProblems = validateForm(values, options, t, language)
  const remaining = Object.fromEntries(FORM_SECTIONS.map((section) => [section, 0])) as Record<
    FormSection,
    number
  >
  for (const field of Object.keys(openProblems)) {
    const section = sectionOfField(field)
    if (section) remaining[section] += 1
  }
  const problemCount = Object.keys(openProblems).length

  // A value out of range is reported when the doctor leaves the field. An empty field is not,
  // because the doctor may still come back to it before saving.
  const onLeaveField = (event: React.FocusEvent<HTMLFormElement>) => {
    const element = event.target
    if (!(element instanceof HTMLInputElement) || element.value.trim() === '') return
    const field = Object.keys(openProblems).find((key) => errorTargetId(key) === element.id)
    if (!field) return
    const message = openProblems[field]
    // The message moves the fields below it, so it waits until a click on them has finished.
    window.setTimeout(() => setErrors((prev) => ({ ...prev, [field]: message })), 200)
  }
  const hasErrors = Object.keys(errors).length > 0 || generalErrors.length > 0
  const medicineLabel = (name: string) => {
    const med = options.medicines.find((m) => m.name === name)
    if (!med) return name
    return language === 'hi' ? med.display_name_hi : med.display_name
  }
  const enumLabel = (field: string, o: { value: string; label: string }) =>
    t(`enums.${field}.${o.value}`, { defaultValue: o.label })

  const FIELD_LABEL_KEYS: Record<string, string> = {
    given_name: 'patientForm.fields.givenName',
    family_name: 'patientForm.fields.familyName',
    given_name_hi: 'patientForm.fields.givenNameHi',
    family_name_hi: 'patientForm.fields.familyNameHi',
    sex: 'patientForm.fields.sex',
    birth_date: 'patientForm.fields.birthDate',
    city: 'patientForm.fields.city',
    language: 'patientForm.fields.language',
    occupation: 'patientForm.fields.occupation',
    fast_template_id: 'patientForm.fields.fastTemplate',
    fast_date: 'patientForm.fields.fastDate',
    fast_word: 'patientForm.fields.fastWord',
    fast_note: 'patientForm.fields.fastNote',
    diagnosis_date: 'patientForm.fields.diagnosisDate',
    hba1c_percent: 'patientForm.fields.hba1c',
    fasting_glucose_mg_dl: 'patientForm.fields.fastingGlucose',
    fasting_insulin_uu_ml: 'patientForm.fields.fastingInsulin',
    egfr: 'patientForm.fields.egfr',
    creatinine_mg_dl: 'patientForm.fields.creatinine',
    weight_kg: 'patientForm.fields.weight',
    height_cm: 'patientForm.fields.height',
    systolic_bp: 'patientForm.fields.systolicBp',
    diastolic_bp: 'patientForm.fields.diastolicBp',
    resting_heart_rate: 'patientForm.fields.restingHeartRate',
    cyp2c9: 'patientForm.fields.cyp2c9',
    heart_disease: 'patientForm.fields.heartDisease',
    hypoglycaemia: 'patientForm.fields.hypoglycaemia',
    self_monitoring: 'patientForm.fields.selfMonitoring',
    physical_labour: 'patientForm.fields.physicalLabour',
    previous_fasting: 'patientForm.fields.previousFasting',
    acute_complications: 'patientForm.fields.acuteComplications',
    pregnancy: 'patientForm.fields.pregnancy',
  }

  const errorTargetId = (key: string) => {
    if (key.startsWith('medicine_dose_')) {
      return fieldId(`med-${key.slice('medicine_dose_'.length)}-dose`)
    }
    return fieldId(key)
  }

  const errorFieldLabel = (key: string) => {
    if (key.startsWith('medicine_dose_')) {
      const rowKey = key.slice('medicine_dose_'.length)
      const rowIndex = values.medicines.findIndex((r) => r.key === rowKey)
      return t('patientForm.medicines.rowLegend', { number: rowIndex >= 0 ? rowIndex + 1 : 1 })
    }
    const labelKey = FIELD_LABEL_KEYS[key]
    return labelKey ? t(labelKey) : key
  }

  const birthDateEcho = (() => {
    if (!isIsoDate(values.birth_date)) return null
    const formatted = formatDate(values.birth_date, language)
    if (isIsoDate(values.fast_date)) {
      const age = ageOn(values.birth_date, values.fast_date)
      if (age >= 0) return t('patientForm.dateEcho.birthAgeFast', { date: formatted, count: age })
    } else {
      const age = ageOn(values.birth_date, todayIso())
      if (age >= 0) return t('patientForm.dateEcho.birthAgeToday', { date: formatted, count: age })
    }
    return t('patientForm.dateEcho.full', { date: formatted })
  })()

  const fastDateEcho = isIsoDate(values.fast_date)
    ? t('patientForm.dateEcho.full', { date: formatDate(values.fast_date, language) })
    : null

  const diagnosisDateEcho = (() => {
    if (!isIsoDate(values.diagnosis_date)) return null
    const formatted = formatDate(values.diagnosis_date, language)
    const target = isIsoDate(values.fast_date) ? values.fast_date : todayIso()
    const years = ageOn(values.diagnosis_date, target)
    if (years >= 0) return t('patientForm.dateEcho.diagnosisYears', { date: formatted, count: years })
    return t('patientForm.dateEcho.full', { date: formatted })
  })()

  const errorEntries = Object.entries(errors)

  const sectionAnchor = (section: FormSection) => ({
    id: fieldId(`section-${section}`),
    tabIndex: -1,
    className: 'scroll-mt-[calc(var(--header-height)+1.5rem)] rounded-2xl outline-none',
  })

  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <GuardedLink
          to={mode === 'edit' && patientId ? `/patients/${patientId}` : '/patients'}
          className="inline-flex w-fit items-center gap-1 text-base text-primary underline-offset-4 hover:underline"
        >
          <ArrowLeft aria-hidden className="size-4" />
          {mode === 'edit' ? t('patientForm.backToPatient') : t('patient.backToList')}
        </GuardedLink>
        <PageHeader
          title={mode === 'edit' ? t('patientForm.editTitle') : t('patientForm.addTitle')}
          lede={
            mode === 'edit'
              ? t('patientForm.editIntro', { name: patientLabel ?? patientId ?? '' })
              : t('patientForm.addIntro')
          }
        />
      </div>

      {hasErrors && (submittedOnce || generalErrors.length > 0) && (
        <Alert
          ref={errorSummaryRef}
          tabIndex={-1}
          aria-labelledby={fieldId('error-summary-title')}
          variant="destructive"
          className="focus:outline-none focus-visible:ring-3 focus-visible:ring-ring"
        >
          <ShieldAlert aria-hidden />
          <AlertTitle id={fieldId('error-summary-title')} className="text-base">
            {t('patientForm.errorSummary')}
          </AlertTitle>
          {(errorEntries.length > 0 || generalErrors.length > 0) && (
            <AlertDescription className="text-base">
              <ul className="grid list-disc gap-1 pl-5">
                {errorEntries.map(([key, msg]) => {
                  const targetId = errorTargetId(key)
                  return (
                    <li key={key}>
                      <a
                        href={`#${targetId}`}
                        onClick={() => {
                          if (OPTIONAL_DETAIL_FIELDS.has(key)) setDetailsOpen(true)
                          window.setTimeout(() => document.getElementById(targetId)?.focus(), 0)
                        }}
                      >
                        {errorFieldLabel(key)}: {msg}
                      </a>
                    </li>
                  )
                })}
                {generalErrors.map((msg) => (
                  <li key={msg}>{msg}</li>
                ))}
              </ul>
            </AlertDescription>
          )}
        </Alert>
      )}

      {/* On a wide screen the list of sections fills the first column, beside the seven parts of the
          form. */}
      <form
        noValidate
        onSubmit={onSubmit}
        onBlur={onLeaveField}
        className="grid gap-x-8 gap-y-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:[&>*]:col-start-2"
      >
        <div className="max-lg:hidden lg:row-span-7 lg:row-start-1 lg:!col-start-1">
          <SectionNavigation
            remaining={remaining}
            showErrors={submittedOnce}
            sectionId={(section) => fieldId(`section-${section}`)}
          />
        </div>
        <Section {...sectionAnchor('identification')} title={t('patientForm.sections.identification')}>
          <div
            role="note"
            className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-base text-amber-950"
          >
            <ShieldAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
            <p>{t('patientForm.privacyNote')}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id={fieldId('given_name')}
              label={t('patientForm.fields.givenName')}
              error={errors.given_name}
            >
              {(describedBy) => (
                <Input
                  id={fieldId('given_name')}
                  className="text-base md:text-base"
                  value={values.given_name}
                  aria-invalid={Boolean(errors.given_name) || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => setField('given_name', e.target.value)}
                />
              )}
            </Field>
            <Field
              id={fieldId('family_name')}
              label={t('patientForm.fields.familyName')}
              error={errors.family_name}
            >
              {(describedBy) => (
                <Input
                  id={fieldId('family_name')}
                  className="text-base md:text-base"
                  value={values.family_name}
                  aria-invalid={Boolean(errors.family_name) || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => setField('family_name', e.target.value)}
                />
              )}
            </Field>
            <Field id={fieldId('sex')} label={t('patientForm.fields.sex')} error={errors.sex}>
              {(describedBy) => (
                <select
                  id={fieldId('sex')}
                  className={NATIVE_SELECT}
                  value={values.sex}
                  aria-invalid={Boolean(errors.sex) || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => setField('sex', e.target.value)}
                >
                  <option value="">{t('patientForm.placeholders.choose')}</option>
                  {options.enums.sex.map((o) => (
                    <option key={o.value} value={o.value}>
                      {enumLabel('sex', o)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field
              id={fieldId('birth_date')}
              label={t('patientForm.fields.birthDate')}
              error={errors.birth_date}
            >
              {(describedBy) => (
                <div className="grid gap-1.5">
                  <Input
                    id={fieldId('birth_date')}
                    type="date"
                    className="text-base md:text-base"
                    value={values.birth_date}
                    aria-invalid={Boolean(errors.birth_date) || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => setField('birth_date', e.target.value)}
                  />
                  {birthDateEcho && <p className="text-base text-muted-foreground">{birthDateEcho}</p>}
                </div>
              )}
            </Field>
            <Field id={fieldId('city')} label={t('patientForm.fields.city')} error={errors.city}>
              {(describedBy) => (
                <select
                  id={fieldId('city')}
                  className={NATIVE_SELECT}
                  value={values.city}
                  aria-invalid={Boolean(errors.city) || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => setField('city', e.target.value)}
                >
                  <option value="">{t('patientForm.placeholders.choose')}</option>
                  {options.cities.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field
              id={fieldId('language')}
              label={t('patientForm.fields.language')}
              error={errors.language}
            >
              {(describedBy) => (
                <select
                  id={fieldId('language')}
                  className={NATIVE_SELECT}
                  value={values.language}
                  aria-invalid={Boolean(errors.language) || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => setField('language', e.target.value)}
                >
                  {options.enums.language.map((o) => (
                    <option key={o.value} value={o.value}>
                      {enumLabel('language', o)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
        </Section>

        <Section {...sectionAnchor('fast')} title={t('patientForm.sections.fast')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field
                id={fieldId('fast_template_id')}
                label={t('patientForm.fields.fastTemplate')}
                error={errors.fast_template_id}
              >
                {(describedBy) => (
                  <WrappingSelect
                    id={fieldId('fast_template_id')}
                    value={values.fast_template_id}
                    placeholder={t('patientForm.placeholders.choose')}
                    aria-invalid={Boolean(errors.fast_template_id) || undefined}
                    aria-describedby={describedBy}
                    onValueChange={(templateId) => {
                      const chosen = options.templates.find((tpl) => tpl.id === templateId)
                      setValues((prev) => ({
                        ...prev,
                        fast_template_id: templateId,
                        fast_word: prev.fast_word || chosen?.word_hi || '',
                      }))
                      setErrors((prev) => {
                        if (!prev.fast_template_id) return prev
                        const next = { ...prev }
                        delete next.fast_template_id
                        return next
                      })
                    }}
                    options={options.templates.map((tpl) => ({
                      value: tpl.id,
                      label: language === 'hi' ? tpl.name_hi : tpl.name,
                    }))}
                  />
                )}
              </Field>
            </div>
            <Field
              id={fieldId('fast_date')}
              label={t('patientForm.fields.fastDate')}
              error={errors.fast_date}
            >
              {(describedBy) => (
                <div className="grid gap-1.5">
                  <Input
                    id={fieldId('fast_date')}
                    type="date"
                    className="text-base md:text-base"
                    value={values.fast_date}
                    aria-invalid={Boolean(errors.fast_date) || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => setField('fast_date', e.target.value)}
                  />
                  {fastDateEcho && <p className="text-base text-muted-foreground">{fastDateEcho}</p>}
                </div>
              )}
            </Field>
          </div>
        </Section>

        <Section {...sectionAnchor('healthRecord')} title={t('patientForm.sections.healthRecord')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id={fieldId('diagnosis_date')}
              label={t('patientForm.fields.diagnosisDate')}
              error={errors.diagnosis_date}
            >
              {(describedBy) => (
                <div className="grid gap-1.5">
                  <Input
                    id={fieldId('diagnosis_date')}
                    type="date"
                    className="text-base md:text-base"
                    value={values.diagnosis_date}
                    aria-invalid={Boolean(errors.diagnosis_date) || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => setField('diagnosis_date', e.target.value)}
                  />
                  {diagnosisDateEcho && (
                    <p className="text-base text-muted-foreground">{diagnosisDateEcho}</p>
                  )}
                </div>
              )}
            </Field>
            <Field
              id={fieldId('hba1c_percent')}
              label={t('patientForm.fields.hba1c')}
              hint={t('patientForm.hints.hba1c')}
              error={errors.hba1c_percent}
            >
              {(describedBy) => (
                <Input
                  id={fieldId('hba1c_percent')}
                  type="number"
                  inputMode="decimal"
                  step={0.1}
                  className="text-base md:text-base"
                  value={values.hba1c_percent}
                  aria-invalid={Boolean(errors.hba1c_percent) || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => setField('hba1c_percent', e.target.value)}
                />
              )}
            </Field>
            <Field
              id={fieldId('fasting_glucose_mg_dl')}
              label={t('patientForm.fields.fastingGlucose')}
              hint={t('patientForm.hints.fastingGlucose')}
              error={errors.fasting_glucose_mg_dl}
            >
              {(describedBy) => (
                <Input
                  id={fieldId('fasting_glucose_mg_dl')}
                  type="number"
                  inputMode="decimal"
                  step={1}
                  className="text-base md:text-base"
                  value={values.fasting_glucose_mg_dl}
                  aria-invalid={Boolean(errors.fasting_glucose_mg_dl) || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => setField('fasting_glucose_mg_dl', e.target.value)}
                />
              )}
            </Field>
            <Field
              id={fieldId('egfr')}
              label={t('patientForm.fields.egfr')}
              hint={t('patientForm.hints.egfr')}
              error={errors.egfr}
            >
              {(describedBy) => (
                <Input
                  id={fieldId('egfr')}
                  type="number"
                  inputMode="decimal"
                  step={1}
                  className="text-base md:text-base"
                  value={values.egfr}
                  aria-invalid={Boolean(errors.egfr) || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => setField('egfr', e.target.value)}
                />
              )}
            </Field>
            <Field
              id={fieldId('weight_kg')}
              label={t('patientForm.fields.weight')}
              hint={t('patientForm.hints.weight')}
              error={errors.weight_kg}
            >
              {(describedBy) => (
                <Input
                  id={fieldId('weight_kg')}
                  type="number"
                  inputMode="decimal"
                  step={0.5}
                  className="text-base md:text-base"
                  value={values.weight_kg}
                  aria-invalid={Boolean(errors.weight_kg) || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => setField('weight_kg', e.target.value)}
                />
              )}
            </Field>
            <Field
              id={fieldId('height_cm')}
              label={t('patientForm.fields.height')}
              hint={t('patientForm.hints.height')}
              error={errors.height_cm}
            >
              {(describedBy) => (
                <Input
                  id={fieldId('height_cm')}
                  type="number"
                  inputMode="decimal"
                  step={1}
                  className="text-base md:text-base"
                  value={values.height_cm}
                  aria-invalid={Boolean(errors.height_cm) || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => setField('height_cm', e.target.value)}
                />
              )}
            </Field>
            <Field
              id={fieldId('systolic_bp')}
              label={t('patientForm.fields.systolicBp')}
              hint={t('patientForm.hints.systolicBp')}
              error={errors.systolic_bp}
            >
              {(describedBy) => (
                <Input
                  id={fieldId('systolic_bp')}
                  type="number"
                  inputMode="numeric"
                  step={1}
                  className="text-base md:text-base"
                  value={values.systolic_bp}
                  aria-invalid={Boolean(errors.systolic_bp) || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => setField('systolic_bp', e.target.value)}
                />
              )}
            </Field>
            <Field
              id={fieldId('diastolic_bp')}
              label={t('patientForm.fields.diastolicBp')}
              hint={t('patientForm.hints.diastolicBp')}
              error={errors.diastolic_bp}
            >
              {(describedBy) => (
                <Input
                  id={fieldId('diastolic_bp')}
                  type="number"
                  inputMode="numeric"
                  step={1}
                  className="text-base md:text-base"
                  value={values.diastolic_bp}
                  aria-invalid={Boolean(errors.diastolic_bp) || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => setField('diastolic_bp', e.target.value)}
                />
              )}
            </Field>
            <Field
              id={fieldId('resting_heart_rate')}
              label={t('patientForm.fields.restingHeartRate')}
              hint={t('patientForm.hints.restingHeartRate')}
              error={errors.resting_heart_rate}
            >
              {(describedBy) => (
                <Input
                  id={fieldId('resting_heart_rate')}
                  type="number"
                  inputMode="numeric"
                  step={1}
                  className="text-base md:text-base"
                  value={values.resting_heart_rate}
                  aria-invalid={Boolean(errors.resting_heart_rate) || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => setField('resting_heart_rate', e.target.value)}
                />
              )}
            </Field>
          </div>
        </Section>

        <Section
          {...sectionAnchor('medicines')}
          title={t('patientForm.sections.medicines')}
          description={t('patientForm.medicines.description')}
        >
          {values.medicines.length === 0 && (
            <p className="text-muted-foreground">{t('patientForm.medicines.empty')}</p>
          )}
          <div className="grid gap-3">
            {values.medicines.map((row, index) => {
              const med = options.medicines.find((m) => m.name === row.name)
              const unit = t(`units.${med?.unit ?? 'mg'}`, { defaultValue: med?.unit ?? 'mg' })
              const times = med?.allowed_times.includes(row.time)
                ? med.allowed_times
                : [row.time, ...(med?.allowed_times ?? [])].sort()
              const doseError = errors[`medicine_dose_${row.key}`]
              const medId = fieldId(`med-${row.key}-name`)
              const doseId = fieldId(`med-${row.key}-dose`)
              const timeId = fieldId(`med-${row.key}-time`)
              const doseHintId = `${doseId}-hint`
              const doseErrId = doseError ? `${doseId}-error` : undefined
              return (
                <fieldset
                  key={row.key}
                  className="grid gap-3 rounded-xl border bg-parchment/50 p-4"
                >
                  <legend className="px-1 font-medium">
                    {t('patientForm.medicines.rowLegend', { number: index + 1 })}
                  </legend>
                  <div className="grid gap-3 sm:grid-cols-[1fr_11rem_10rem_auto] sm:items-end">
                    <div className="grid gap-1.5">
                      <Label htmlFor={medId} className="text-base">
                        {t('patientForm.medicines.medicine')}
                      </Label>
                      <select
                        ref={(el) => {
                          medSelectRefs.current[row.key] = el
                        }}
                        id={medId}
                        className={NATIVE_SELECT}
                        value={row.name}
                        onChange={(e) => {
                          const chosen = options.medicines.find((m) => m.name === e.target.value)
                          updateMedicine(index, {
                            name: e.target.value,
                            dose: chosen ? String(chosen.standard_dose) : row.dose,
                          })
                        }}
                      >
                        {options.medicines.map((m) => (
                          <option key={m.name} value={m.name}>
                            {medicineLabel(m.name)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor={doseId} className="text-base">
                        {t('patientForm.medicines.dose')} ({unit})
                      </Label>
                      <Input
                        id={doseId}
                        type="number"
                        inputMode="decimal"
                        step={med?.unit === 'units' ? 1 : 0.5}
                        className="text-base md:text-base"
                        value={row.dose}
                        aria-invalid={Boolean(doseError) || undefined}
                        aria-describedby={[doseHintId, doseErrId].filter(Boolean).join(' ')}
                        onChange={(e) => updateMedicine(index, { dose: e.target.value })}
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor={timeId} className="text-base">
                        {t('patientForm.medicines.time')}
                      </Label>
                      <select
                        id={timeId}
                        className={NATIVE_SELECT}
                        value={row.time}
                        onChange={(e) => updateMedicine(index, { time: e.target.value })}
                      >
                        {times.map((time) => (
                          <option key={time} value={time}>
                            {formatTime(`2000-01-01T${time}`, language)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t('patientForm.medicines.remove', { number: index + 1 })}
                      title={t('patientForm.medicines.remove', { number: index + 1 })}
                      onClick={() => removeMedicineRow(index)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                  {med && (
                    <p id={doseHintId} className="text-base text-muted-foreground">
                      {t('patientForm.medicines.doseHint', {
                        max: formatNumber(med.max_single_dose, language, 1),
                        unit,
                      })}
                    </p>
                  )}
                  {doseError && (
                    <p id={doseErrId} role="alert" className="text-base text-destructive">
                      {doseError}
                    </p>
                  )}
                </fieldset>
              )
            })}
          </div>
          <Button
            ref={addMedButtonRef}
            type="button"
            variant="outline"
            className="w-fit text-base"
            onClick={addMedicineRow}
          >
            <Plus aria-hidden />
            {t('patientForm.medicines.add')}
          </Button>
        </Section>

        <Section {...sectionAnchor('riskFactors')} title={t('patientForm.sections.riskFactors')}>
          {(() => {
            const egfrNum = values.egfr.trim() === '' ? NaN : Number(values.egfr)
            const sysNum = values.systolic_bp.trim() === '' ? NaN : Number(values.systolic_bp)
            const diaNum = values.diastolic_bp.trim() === '' ? NaN : Number(values.diastolic_bp)
            const suggested: Partial<Record<'hypertension' | 'chronic_kidney_disease', boolean>> = {
              hypertension:
                ((Number.isFinite(sysNum) && sysNum >= 140) ||
                  (Number.isFinite(diaNum) && diaNum >= 90)) &&
                !values.hypertension,
              chronic_kidney_disease:
                Number.isFinite(egfrNum) && egfrNum < 60 && !values.chronic_kidney_disease,
            }
            return (
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ['hypertension', 'patientForm.fields.hypertension'],
                    ['chronic_kidney_disease', 'patientForm.fields.chronicKidneyDisease'],
                    ['frail_or_impaired_cognition', 'patientForm.fields.frailOrImpairedCognition'],
                    ['support_at_home', 'patientForm.fields.supportAtHome'],
                  ] as const
                ).map(([field, labelKey]) => {
                  const showNote =
                    (field === 'hypertension' || field === 'chronic_kidney_disease') &&
                    Boolean(suggested[field])
                  const noteId = showNote ? `${fieldId(field)}-note` : undefined
                  return (
                    <div key={field} className="grid content-start gap-1">
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id={fieldId(field)}
                          checked={values[field]}
                          aria-describedby={noteId}
                          onCheckedChange={(checked) => setField(field, checked === true)}
                        />
                        <Label htmlFor={fieldId(field)} className="text-base font-normal">
                          {t(labelKey)}
                        </Label>
                      </div>
                      {showNote && (
                        <p id={noteId} className="pl-6 text-base text-amber-950">
                          {t('patientForm.hints.conditionSuggested')}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })()}
          <div className="grid gap-4 sm:grid-cols-2">
            {(
              [
                ['heart_disease', 'patientForm.fields.heartDisease'],
                ['hypoglycaemia', 'patientForm.fields.hypoglycaemia'],
                ['self_monitoring', 'patientForm.fields.selfMonitoring'],
                ['physical_labour', 'patientForm.fields.physicalLabour'],
                ['previous_fasting', 'patientForm.fields.previousFasting'],
                ['pregnancy', 'patientForm.fields.pregnancy'],
                ['acute_complications', 'patientForm.fields.acuteComplications'],
              ] as const
            ).map(([field, labelKey]) => (
              <Field key={field} id={fieldId(field)} label={t(labelKey)} error={errors[field]}>
                {(describedBy) => (
                  <WrappingSelect
                    id={fieldId(field)}
                    value={values[field]}
                    placeholder={t('patientForm.placeholders.choose')}
                    aria-invalid={Boolean(errors[field]) || undefined}
                    aria-describedby={describedBy}
                    onValueChange={(value) => setField(field, value)}
                    options={options.enums[field].map((o) => ({
                      value: o.value,
                      label: enumLabel(field, o),
                    }))}
                  />
                )}
              </Field>
            ))}
          </div>
        </Section>

        <details
          open={detailsOpen}
          onToggle={(e) => setDetailsOpen(e.currentTarget.open)}
          className="group/details rounded-2xl bg-card p-5 ring-1 ring-border sm:p-6"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-md text-xl leading-tight font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <span>{t('patientForm.sections.moreDetails')}</span>
            <ChevronDown
              aria-hidden
              className="size-5 shrink-0 transition-transform duration-200 ease-out-strong group-open/details:rotate-180"
            />
          </summary>
          <div className="mt-6 grid gap-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id={fieldId('given_name_hi')}
                label={t('patientForm.fields.givenNameHi')}
                error={errors.given_name_hi}
              >
                {(describedBy) => (
                  <Input
                    id={fieldId('given_name_hi')}
                    lang="hi"
                    className="text-base md:text-base"
                    value={values.given_name_hi}
                    aria-invalid={Boolean(errors.given_name_hi) || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => setField('given_name_hi', e.target.value)}
                  />
                )}
              </Field>
              <Field
                id={fieldId('family_name_hi')}
                label={t('patientForm.fields.familyNameHi')}
                error={errors.family_name_hi}
              >
                {(describedBy) => (
                  <Input
                    id={fieldId('family_name_hi')}
                    lang="hi"
                    className="text-base md:text-base"
                    value={values.family_name_hi}
                    aria-invalid={Boolean(errors.family_name_hi) || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => setField('family_name_hi', e.target.value)}
                  />
                )}
              </Field>
              <Field
                id={fieldId('occupation')}
                label={t('patientForm.fields.occupation')}
                error={errors.occupation}
              >
                {(describedBy) => (
                  <Input
                    id={fieldId('occupation')}
                    className="text-base md:text-base"
                    value={values.occupation}
                    aria-describedby={describedBy}
                    onChange={(e) => setField('occupation', e.target.value)}
                  />
                )}
              </Field>
              <Field
                id={fieldId('fast_word')}
                label={t('patientForm.fields.fastWord')}
                error={errors.fast_word}
              >
                {(describedBy) => (
                  <select
                    id={fieldId('fast_word')}
                    className={NATIVE_SELECT}
                    value={values.fast_word}
                    aria-invalid={Boolean(errors.fast_word) || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => setField('fast_word', e.target.value)}
                  >
                    <option value="">{t('patientForm.placeholders.fastWordDefault')}</option>
                    {options.fast_words.map((o) => (
                      <option key={o.value} value={o.value} lang={language === 'hi' ? 'hi' : 'en'}>
                        {enumLabel('fast_word', o)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <div className="sm:col-span-2">
                <Field
                  id={fieldId('fast_note')}
                  label={t('patientForm.fields.fastNote')}
                  error={errors.fast_note}
                >
                  {(describedBy) => (
                    <Input
                      id={fieldId('fast_note')}
                      className="text-base md:text-base"
                      value={values.fast_note}
                      aria-describedby={describedBy}
                      onChange={(e) => setField('fast_note', e.target.value)}
                    />
                  )}
                </Field>
              </div>
            </div>

            <fieldset className="grid gap-2">
              <legend className="text-base font-medium">{t('patientForm.fields.fastsKept')}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {options.templates.map((tpl) => {
                  const checkId = fieldId(`kept-${tpl.id}`)
                  const checked = values.fasts_kept.includes(tpl.id)
                  return (
                    <div key={tpl.id} className="flex items-start gap-2">
                      <Checkbox
                        id={checkId}
                        checked={checked}
                        onCheckedChange={(state) => {
                          setField(
                            'fasts_kept',
                            state === true
                              ? [...values.fasts_kept, tpl.id]
                              : values.fasts_kept.filter((id) => id !== tpl.id),
                          )
                        }}
                      />
                      <Label htmlFor={checkId} className="text-base font-normal">
                        {language === 'hi' ? tpl.name_hi : tpl.name}
                      </Label>
                    </div>
                  )
                })}
              </div>
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field
                id={fieldId('fasting_insulin_uu_ml')}
                label={t('patientForm.fields.fastingInsulin')}
                hint={t('patientForm.hints.fastingInsulin')}
                error={errors.fasting_insulin_uu_ml}
              >
                {(describedBy) => (
                  <Input
                    id={fieldId('fasting_insulin_uu_ml')}
                    type="number"
                    inputMode="decimal"
                    step={0.5}
                    className="text-base md:text-base"
                    value={values.fasting_insulin_uu_ml}
                    aria-invalid={Boolean(errors.fasting_insulin_uu_ml) || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => setField('fasting_insulin_uu_ml', e.target.value)}
                  />
                )}
              </Field>
              <Field
                id={fieldId('creatinine_mg_dl')}
                label={t('patientForm.fields.creatinine')}
                hint={t('patientForm.hints.creatinine')}
                error={errors.creatinine_mg_dl}
              >
                {(describedBy) => (
                  <Input
                    id={fieldId('creatinine_mg_dl')}
                    type="number"
                    inputMode="decimal"
                    step={0.1}
                    className="text-base md:text-base"
                    value={values.creatinine_mg_dl}
                    aria-invalid={Boolean(errors.creatinine_mg_dl) || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => setField('creatinine_mg_dl', e.target.value)}
                  />
                )}
              </Field>
              <Field
                id={fieldId('cyp2c9')}
                label={t('patientForm.fields.cyp2c9')}
                error={errors.cyp2c9}
              >
                {(describedBy) => (
                  <WrappingSelect
                    id={fieldId('cyp2c9')}
                    value={values.cyp2c9}
                    placeholder={t('patientForm.placeholders.cyp2c9Default')}
                    aria-invalid={Boolean(errors.cyp2c9) || undefined}
                    aria-describedby={describedBy}
                    onValueChange={(value) => setField('cyp2c9', value === '__default__' ? '' : value)}
                    options={[
                      { value: '__default__', label: t('patientForm.placeholders.cyp2c9Default') },
                      ...options.enums.cyp2c9.map((o) => ({
                        value: o.value,
                        label: enumLabel('cyp2c9', o),
                      })),
                    ]}
                  />
                )}
              </Field>
            </div>
          </div>
        </details>

        {/* The save button stays on the screen, with what the form still needs beside it. */}
        <div className="sticky bottom-[calc(var(--tab-bar-height)+0.75rem)] z-20 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-card p-3 text-base shadow-[0_10px_32px_rgba(16,39,43,0.2)] ring-1 ring-border">
          <p className="flex items-center gap-2 px-1 sm:flex-1" role="status">
            {problemCount === 0 ? (
              <CircleCheck aria-hidden className="size-5 shrink-0 text-emerald-700" />
            ) : (
              <Circle aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            )}
            {problemCount === 0
              ? t('patientForm.allComplete')
              : t('patientForm.remaining', { count: problemCount })}
          </p>
          <div className="flex gap-2 max-sm:w-full">
            <GuardedLink
              to={mode === 'edit' && patientId ? `/patients/${patientId}` : '/patients'}
              className={cn(buttonVariants({ variant: 'ghost' }), 'h-11 text-base')}
            >
              {t('common.cancel')}
            </GuardedLink>
            <Button type="submit" disabled={save.isPending} className="h-11 px-6 text-base max-sm:flex-1">
              {save.isPending && <LoaderCircle aria-hidden className="animate-spin" />}
              {save.isPending ? t('patientForm.saving') : t('patientForm.save')}
            </Button>
          </div>
        </div>
      </form>
    </div>
  )
}

/** Screen for adding a new patient on this computer or editing an existing local patient. */
export function PatientFormPage() {
  const { id } = useParams()
  const mode = id ? 'edit' : 'create'
  const { t } = useTranslation()
  usePageTitle(t(mode === 'edit' ? 'patientForm.editTitle' : 'patientForm.addTitle'))
  const patientName = usePatientName()
  const options = useQuery({
    queryKey: ['patient-form-options'],
    queryFn: fetchPatientFormOptions,
    staleTime: Infinity,
  })
  const patients = useQuery({
    queryKey: ['patients'],
    queryFn: fetchPatients,
    enabled: mode === 'edit',
  })
  const row = patients.data?.find((r) => r.patient_id === id)
  const isSynthetic = Boolean(id && (id.startsWith('SY-') || row?.source === 'synthetic'))
  const record = useQuery({
    queryKey: ['patient-record', id],
    queryFn: () => fetchPatientRecord(id!),
    enabled: mode === 'edit' && !isSynthetic,
    retry: false,
  })
  const initial = options.data
    ? mode === 'create'
      ? defaultFormValues(options.data)
      : record.data
        ? valuesFromRecord(record.data)
        : null
    : null

  if (mode === 'edit' && (isSynthetic || (record.error instanceof ApiError && record.error.status === 403))) {
    return (
      <EmptyNotice
        icon={UserX}
        headingLevel={1}
        title={t('patientForm.editTitle')}
        body={t('patientForm.syntheticForbidden')}
        linkTo={`/patients/${id}`}
        linkLabel={t('patientForm.backToPatient')}
      />
    )
  }

  if (options.isError) return <LoadError error={options.error} onRetry={() => void options.refetch()} />
  if (mode === 'edit' && record.isError) {
    return <LoadError error={record.error} onRetry={() => void record.refetch()} />
  }
  if (!options.data || (mode === 'edit' && !record.data) || !initial) {
    return <Loading />
  }

  return (
    <PatientFormEditor
      key={`${mode}-${id ?? 'new'}`}
      mode={mode}
      patientId={id}
      patientLabel={row ? patientName(row) : id}
      options={options.data}
      initialValues={initial}
    />
  )
}
