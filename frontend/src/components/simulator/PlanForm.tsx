import { Plus, Trash2 } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  FastingPlan,
  FoodCategory,
  PlannedActivity,
  PlannedMeal,
  PlannedMedicine,
  PlanOptions,
} from '@/api/types'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { WrappingSelect } from '@/components/ui/select'
import {
  addDays,
  addMinutes,
  daysBetween,
  formatNumber,
  formatTime,
  joinDateTime,
  splitDateTime,
  toDate,
} from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  activityLabel,
  formatEventTime,
  isFastingDoseWithoutMeal,
  planSpansMultipleDays,
} from './plan'

// The plan form of the fasting plan simulator (docs/prd.md, Screen 3). The form edits a
// plan in the format of the API. Rozmarra never changes a plan by itself: every change
// comes from the doctor.

const SELECT =
  'h-9 w-full rounded-md border border-input bg-background px-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'
const DAY_OFFSETS = [-1, 0, 1, 2] as const


function useRowKeys(items: readonly unknown[], prefix: string) {
  const counterRef = useRef(items.length)
  const [state, setState] = useState<{ items: readonly unknown[]; keys: string[] }>(() => ({
    items,
    keys: items.map((_, index) => `${prefix}-${index}`),
  }))

  useEffect(() => {
    if (state.items !== items) {
      setState({
        items,
        keys: items.map(() => `${prefix}-${counterRef.current++}`),
      })
    }
  }, [items, prefix, state.items])

  const keys = items.map((_, index) => state.keys[index] ?? `${prefix}-pending-${index}`)

  return {
    keys,
    markEdit: (nextItems: readonly unknown[]) => {
      setState((prev) => ({ items: nextItems, keys: prev.keys }))
    },
    markAdd: (nextItems: readonly unknown[]) => {
      const addedKey = `${prefix}-${counterRef.current++}`
      setState((prev) => ({ items: nextItems, keys: [...prev.keys, addedKey] }))
    },
    markRemove: (index: number, nextItems: readonly unknown[]) => {
      setState((prev) => ({
        items: nextItems,
        keys: prev.keys.filter((_, k) => k !== index),
      }))
    },
  }
}

function DateTimeField({
  label,
  context,
  value,
  planDate,
  onChange,
  invalid,
  describedBy,
}: {
  label: string
  // What the field belongs to, for example the name of a medicine, for screen readers.
  context?: string
  value: string
  planDate: string
  onChange: (value: string) => void
  invalid?: boolean
  describedBy?: string
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const { date, time } = splitDateTime(value)
  const twelveHour = formatTime(value, i18n.language)
  const offset = daysBetween(planDate, date)
  const name = context ? `${context}, ${label}` : label
  const offsets: number[] = DAY_OFFSETS.includes(offset as (typeof DAY_OFFSETS)[number])
    ? [...DAY_OFFSETS]
    : [...DAY_OFFSETS, offset]
  const timeEchoId = `${id}-time-echo`
  const timeDescribedBy = [describedBy, timeEchoId].filter(Boolean).join(' ')
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 text-base font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        <div className="min-w-[12rem] flex-1">
          <label htmlFor={`${id}-day`} className="sr-only">
            {t('form.fieldDay', { name })}
          </label>
          <select
            id={`${id}-day`}
            className={SELECT}
            value={offset}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            onChange={(e) => onChange(joinDateTime(addDays(planDate, Number(e.target.value)), time))}
          >
            {offsets.map((o) => (
              <option key={o} value={o}>
                {t(`form.dayOffset.${o}`, { defaultValue: t('form.dayOffsetOther', { count: o }) })}
              </option>
            ))}
          </select>
        </div>
        <div className="w-full min-w-[8.5rem] sm:w-[8.5rem]">
          <label htmlFor={`${id}-time`} className="sr-only">
            {t('form.fieldTime', { name })}
          </label>
          <Input
            id={`${id}-time`}
            type="time"
            className="text-base md:text-base"
            value={time}
            aria-invalid={invalid || undefined}
            aria-describedby={timeDescribedBy}
            onChange={(e) => e.target.value && onChange(joinDateTime(date, e.target.value))}
          />
          {/* The browser may show the time input in the 24-hour clock, so the dashboard
              repeats the time in the 12-hour clock that the rest of Rozmarra uses. */}
          <p id={timeEchoId} className="mt-1 text-base text-muted-foreground">
            <span className="sr-only">{t('form.timeEcho', { time: twelveHour })}</span>
            <span aria-hidden>{twelveHour}</span>
          </p>
        </div>
      </div>
    </fieldset>
  )
}

function NumberField({
  label,
  context,
  value,
  unit,
  step,
  min = 0,
  onChange,
  invalid,
  describedBy,
  inputRef,
}: {
  label: string
  context?: string
  value: number
  unit: string
  step: number
  min?: number
  onChange: (value: number) => void
  invalid?: boolean
  describedBy?: string
  inputRef?: (el: HTMLInputElement | null) => void
}) {
  const id = useId()
  return (
    <div className="grid gap-1">
      <Label htmlFor={id} className="text-base">
        {label}
        {context && <span className="sr-only">, {context}</span>}
      </Label>
      <div className="flex items-center gap-2">
        <Input
          ref={inputRef}
          id={id}
          type="number"
          inputMode="decimal"
          className="text-base md:text-base"
          value={Number.isFinite(value) ? value : ''}
          step={step}
          min={min}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value === '' ? Number.NaN : Number(e.target.value))}
        />
        <span className="shrink-0 text-base text-muted-foreground">{unit}</span>
      </div>
    </div>
  )
}

function Group({
  title,
  children,
  onAdd,
  addLabel,
  addButtonRef,
}: {
  title: string
  children: ReactNode
  onAdd?: () => void
  addLabel?: string
  addButtonRef?: RefObject<HTMLButtonElement | null>
}) {
  return (
    <section className="grid gap-3 border-t pt-4">
      <h3 className="text-lg font-semibold">{title}</h3>
      {children}
      {onAdd && (
        <Button
          ref={addButtonRef}
          type="button"
          variant="outline"
          className="w-fit text-base"
          onClick={onAdd}
        >
          <Plus aria-hidden />
          {addLabel}
        </Button>
      )}
    </section>
  )
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Trash2 aria-hidden />
    </Button>
  )
}

interface Props {
  plan: FastingPlan
  onChange: (plan: FastingPlan) => void
  options: PlanOptions
}

export function PlanForm({ plan, onChange, options }: Props) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const id = useId()
  const set = (patch: Partial<FastingPlan>) => onChange({ ...plan, ...patch })

  const mealRowKeys = useRowKeys(plan.meals, 'meal')
  const medicineRowKeys = useRowKeys(plan.medicines, 'medicine')
  const activityRowKeys = useRowKeys(plan.activities, 'activity')

  const mealFirstRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const medFirstRefs = useRef<Record<string, HTMLSelectElement | null>>({})
  const medDoseRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const activityFirstRefs = useRef<Record<string, HTMLSelectElement | null>>({})
  const hiEditedMeals = useState<Record<string, boolean>>({})
  const [hiEditedRows, setHiEditedRows] = hiEditedMeals
  const addMealButtonRef = useRef<HTMLButtonElement>(null)
  const addMedicineButtonRef = useRef<HTMLButtonElement>(null)
  const addActivityButtonRef = useRef<HTMLButtonElement>(null)

  const setMeal = (i: number, patch: Partial<PlannedMeal>) => {
    const nextMeals = plan.meals.map((m, k) => (k === i ? { ...m, ...patch } : m))
    mealRowKeys.markEdit(nextMeals)
    set({ meals: nextMeals })
  }
  const setMedicine = (i: number, patch: Partial<PlannedMedicine>) => {
    const nextMedicines = plan.medicines.map((m, k) => (k === i ? { ...m, ...patch } : m))
    medicineRowKeys.markEdit(nextMedicines)
    set({ medicines: nextMedicines })
  }
  const setActivity = (i: number, patch: Partial<PlannedActivity>) => {
    const nextActivities = plan.activities.map((a, k) => (k === i ? { ...a, ...patch } : a))
    activityRowKeys.markEdit(nextActivities)
    set({ activities: nextActivities })
  }

  const removeMeal = (index: number) => {
    const remainingKeys = mealRowKeys.keys.filter((_, k) => k !== index)
    const nextMeals = plan.meals.filter((_, k) => k !== index)
    mealRowKeys.markRemove(index, nextMeals)
    set({ meals: nextMeals })
    const targetKey = remainingKeys[index] ?? remainingKeys[index - 1]
    window.setTimeout(() => {
      if (targetKey) mealFirstRefs.current[targetKey]?.focus()
      else addMealButtonRef.current?.focus()
    }, 0)
  }

  const removeMedicine = (index: number) => {
    const remainingKeys = medicineRowKeys.keys.filter((_, k) => k !== index)
    const nextMedicines = plan.medicines.filter((_, k) => k !== index)
    medicineRowKeys.markRemove(index, nextMedicines)
    set({ medicines: nextMedicines })
    const targetKey = remainingKeys[index] ?? remainingKeys[index - 1]
    window.setTimeout(() => {
      const target = targetKey
        ? (medFirstRefs.current[targetKey] ?? medDoseRefs.current[targetKey])
        : null
      if (target) target.focus()
      else addMedicineButtonRef.current?.focus()
    }, 0)
  }

  const removeActivity = (index: number) => {
    const remainingKeys = activityRowKeys.keys.filter((_, k) => k !== index)
    const nextActivities = plan.activities.filter((_, k) => k !== index)
    activityRowKeys.markRemove(index, nextActivities)
    set({ activities: nextActivities })
    const targetKey = remainingKeys[index] ?? remainingKeys[index - 1]
    window.setTimeout(() => {
      if (targetKey) activityFirstRefs.current[targetKey]?.focus()
      else addActivityButtonRef.current?.focus()
    }, 0)
  }

  const fastEndInvalid = toDate(plan.fast_end).getTime() <= toDate(plan.fast_start).getTime()
  const fastEndErrorId = `${id}-fast-end-error`

  const medicineOf = (name: string) => options.medicines.find((m) => m.name === name)
  const medicineName = (name: string) => {
    const m = medicineOf(name)
    if (!m) return name
    return language === 'hi' ? m.display_name_hi : m.display_name
  }
  const unitText = (unit: string) => t(`units.${unit}`, { defaultValue: unit })
  const multiDay = planSpansMultipleDays(plan.date, [
    plan.fast_start,
    plan.fast_end,
    ...plan.meals.map((m) => m.time),
    ...plan.medicines.map((m) => m.time),
    ...plan.activities.flatMap((a) => [a.start, a.end]),
  ])

  return (
    <form className="grid gap-4 text-base" onSubmit={(e) => e.preventDefault()}>
      <div className="grid gap-1">
        <Label htmlFor={`${id}-name`} className="text-base">
          {t('form.planName')}
        </Label>
        <Input
          id={`${id}-name`}
          className="text-base md:text-base"
          value={plan.plan_name}
          onChange={(e) => set({ plan_name: e.target.value })}
        />
      </div>

      <Group title={t('form.fastTitle')}>
        <div className="grid gap-3">
          <DateTimeField
            label={t('form.fastStart')}
            value={plan.fast_start}
            planDate={plan.date}
            onChange={(v) => set({ fast_start: v })}
          />
          <DateTimeField
            label={t('form.fastEnd')}
            value={plan.fast_end}
            planDate={plan.date}
            invalid={fastEndInvalid}
            describedBy={fastEndInvalid ? fastEndErrorId : undefined}
            onChange={(v) => set({ fast_end: v })}
          />
        </div>
        {fastEndInvalid && (
          <p id={fastEndErrorId} role="alert" className="text-destructive">
            {t('form.problems.fastEnd')}
          </p>
        )}
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${id}-water`}
            checked={plan.water_allowed}
            onCheckedChange={(checked) => set({ water_allowed: checked === true })}
          />
          <Label htmlFor={`${id}-water`} className="text-base font-normal">
            {t('form.waterAllowed')}
          </Label>
        </div>
      </Group>

      <Group
        title={t('form.mealsTitle')}
        addLabel={t('form.addMeal')}
        addButtonRef={addMealButtonRef}
        onAdd={() => {
          const nextMeals = [
            ...plan.meals,
            {
              time: plan.fast_end,
              label: t('form.newMeal'),
              label_hi: language === 'hi' ? t('form.newMeal') : '',
              food_category: 'mixed' as const,
              carbs_g: 40,
              breaks_fast: false,
            },
          ]
          mealRowKeys.markAdd(nextMeals)
          set({ meals: nextMeals })
        }}
      >
        {plan.meals.length === 0 && <p className="text-muted-foreground">{t('form.noMeals')}</p>}
        {plan.meals.map((meal, i) => {
          const rowKey = mealRowKeys.keys[i]
          const carbsInvalid = !Number.isFinite(meal.carbs_g) || meal.carbs_g < 0
          const carbsErrorId = `${id}-${rowKey}-carbs-error`
          const gramsUnit = unitText('g')
          const showHiLabel =
            language === 'hi' && (Boolean(meal.label_hi) || Boolean(hiEditedRows[rowKey]))
          const contextLabel = showHiLabel ? meal.label_hi || meal.label : meal.label
          return (
            <fieldset key={rowKey} className="grid gap-3 rounded-lg border bg-background p-3">
              <legend className="px-1 font-medium">
                {t('form.mealNumber', { number: i + 1 })}
              </legend>
              <div className="flex items-end gap-2">
                <div className="grid flex-1 gap-1">
                  <Label htmlFor={`${id}-${rowKey}-label`} className="text-base">
                    {t('form.mealLabel')}
                  </Label>
                  <Input
                    ref={(el) => {
                      mealFirstRefs.current[rowKey] = el
                    }}
                    id={`${id}-${rowKey}-label`}
                    className="text-base md:text-base"
                    value={showHiLabel ? meal.label_hi : meal.label}
                    onChange={(e) => {
                      if (language === 'hi') {
                        setHiEditedRows((prev) =>
                          prev[rowKey] ? prev : { ...prev, [rowKey]: true },
                        )
                        setMeal(i, { label_hi: e.target.value })
                      } else {
                        setMeal(i, { label: e.target.value })
                      }
                    }}
                  />
                </div>
                <RemoveButton
                  label={t('form.removeMeal', { number: i + 1 })}
                  onClick={() => removeMeal(i)}
                />
              </div>
              <div className="grid gap-3">
                <DateTimeField
                  label={t('form.time')}
                  context={contextLabel}
                  value={meal.time}
                  planDate={plan.date}
                  onChange={(v) => setMeal(i, { time: v })}
                />
                <NumberField
                  label={t('form.carbs')}
                  context={contextLabel}
                  value={meal.carbs_g}
                  unit={gramsUnit}
                  step={5}
                  invalid={carbsInvalid}
                  describedBy={carbsInvalid ? carbsErrorId : undefined}
                  onChange={(v) => setMeal(i, { carbs_g: v })}
                />
                {carbsInvalid && (
                  <p id={carbsErrorId} role="alert" className="text-destructive">
                    {t('form.problems.carbs', { unit: gramsUnit })}
                  </p>
                )}
              </div>
              <div className="grid gap-1">
                <Label htmlFor={`${id}-${rowKey}-food`} className="text-base">
                  {t('form.foodType')}
                </Label>
                <WrappingSelect
                  id={`${id}-${rowKey}-food`}
                  value={meal.food_category}
                  onValueChange={(food) => setMeal(i, { food_category: food as FoodCategory })}
                  options={options.food_categories.map((c) => ({
                    value: c.id,
                    label: t(`form.food.${c.id}`, { defaultValue: c.label }),
                  }))}
                />
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id={`${id}-${rowKey}-breaks`}
                  checked={meal.breaks_fast}
                  onCheckedChange={(checked) => {
                    // Only one meal can break the fast, so ticking one meal clears the others.
                    const nextMeals = plan.meals.map((m, k) =>
                      k === i
                        ? { ...m, breaks_fast: checked === true }
                        : { ...m, breaks_fast: checked === true ? false : m.breaks_fast },
                    )
                    mealRowKeys.markEdit(nextMeals)
                    set({ meals: nextMeals })
                  }}
                />
                <Label htmlFor={`${id}-${rowKey}-breaks`} className="text-base font-normal">
                  {t('form.breaksFast')}
                </Label>
              </div>
            </fieldset>
          )
        })}
      </Group>

      <Group
        title={t('form.medicinesTitle')}
        addLabel={t('form.addMedicine')}
        addButtonRef={addMedicineButtonRef}
        onAdd={() => {
          const first = options.medicines.find((m) => m.for_diabetes)
          if (!first) return
          const nextMedicines = [
            ...plan.medicines,
            {
              name: first.name,
              dose: first.standard_dose,
              time: plan.fast_start,
              usual_dose: null,
              usual_time: null,
            },
          ]
          medicineRowKeys.markAdd(nextMedicines)
          set({ medicines: nextMedicines })
        }}
      >
        {plan.medicines.length === 0 && (
          <p className="text-muted-foreground">{t('form.noMedicines')}</p>
        )}
        {plan.medicines.map((dose, i) => {
          const rowKey = medicineRowKeys.keys[i]
          const medicine = medicineOf(dose.name)
          const unit = unitText(medicine?.unit ?? '')
          const doseNonPositive = !Number.isFinite(dose.dose) || dose.dose <= 0
          const doseTooHigh = Boolean(
            medicine && Number.isFinite(dose.dose) && dose.dose > medicine.max_single_dose,
          )
          const doseInvalid = doseNonPositive || doseTooHigh
          const isSulfonylurea = medicine?.medicine_class === 'sulfonylurea'
          const fastingDoseWarn = isFastingDoseWithoutMeal(dose, plan, options)
          const helpId = `${id}-${rowKey}-help`
          return (
            <fieldset key={rowKey} className="grid gap-3 rounded-lg border bg-background p-3">
              <legend className="px-1 font-medium">
                {t('form.medicineNumber', { number: i + 1 })}
              </legend>
              <div className="flex items-end gap-2">
                <div className="grid flex-1 gap-1">
                  <Label htmlFor={`${id}-${rowKey}-name`} className="text-base">
                    {t('form.medicine')}
                  </Label>
                  <select
                    ref={(el) => {
                      medFirstRefs.current[rowKey] = el
                    }}
                    id={`${id}-${rowKey}-name`}
                    className={SELECT}
                    value={dose.name}
                    onChange={(e) => {
                      const nextName = e.target.value
                      const chosen = medicineOf(nextName)
                      setMedicine(i, {
                        name: nextName,
                        dose: chosen?.standard_dose ?? dose.dose,
                        ...(nextName !== dose.name ? { usual_dose: null, usual_time: null } : {}),
                      })
                    }}
                  >
                    {options.medicines
                      .filter((m) => m.for_diabetes || m.name === dose.name)
                      .map((m) => (
                        <option key={m.name} value={m.name}>
                          {medicineName(m.name)}
                        </option>
                      ))}
                  </select>
                </div>
                <RemoveButton
                  label={t('form.removeMedicine', {
                    number: i + 1,
                    name: medicineName(dose.name),
                  })}
                  onClick={() => removeMedicine(i)}
                />
              </div>
              <div className="grid gap-3">
                <NumberField
                  inputRef={(el) => {
                    medDoseRefs.current[rowKey] = el
                  }}
                  label={t('form.dose')}
                  context={medicineName(dose.name)}
                  value={dose.dose}
                  unit={unit}
                  step={medicine?.unit === 'units' ? 1 : 0.5}
                  invalid={doseInvalid}
                  describedBy={helpId}
                  onChange={(v) => setMedicine(i, { dose: v })}
                />
                <DateTimeField
                  label={t('form.time')}
                  context={medicineName(dose.name)}
                  value={dose.time}
                  planDate={plan.date}
                  onChange={(v) => setMedicine(i, { time: v })}
                />
              </div>
              <p
                id={helpId}
                role={doseInvalid ? 'alert' : undefined}
                className={cn('text-muted-foreground', doseInvalid && 'text-destructive')}
              >
                {doseNonPositive
                  ? t('form.problems.dosePositive', { unit })
                  : doseTooHigh && medicine
                    ? t('form.problems.dose', {
                        max: formatNumber(medicine.max_single_dose, language, 1),
                        unit,
                      })
                    : dose.usual_dose != null && dose.usual_time
                      ? t('form.usualDose', {
                          dose: formatNumber(dose.usual_dose, language, 1),
                          unit,
                          time: formatTime(dose.usual_time, language),
                        })
                      : t('form.addedMedicine')}
              </p>
              {isSulfonylurea && (
                <p className="text-muted-foreground">{t('form.sulfonylureaNote')}</p>
              )}
              {fastingDoseWarn && (
                <p
                  role="note"
                  className="rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-base text-amber-950"
                >
                  {t('results.fastingDoseCaution', {
                    medicine: medicineName(dose.name),
                    time: formatEventTime(dose.time, plan.date, multiDay, language, t, 'sentence'),
                  })}
                </p>
              )}
            </fieldset>
          )
        })}
      </Group>

      <Group
        title={t('form.activitiesTitle')}
        addLabel={t('form.addActivity')}
        addButtonRef={addActivityButtonRef}
        onAdd={() => {
          const preset = options.activities[0]
          const start = plan.fast_end
          const nextActivities = [
            ...plan.activities,
            {
              start,
              end: addMinutes(start, preset.minutes),
              label: preset.label,
              mets: preset.mets,
            },
          ]
          activityRowKeys.markAdd(nextActivities)
          set({ activities: nextActivities })
        }}
      >
        {plan.activities.length === 0 && (
          <p className="text-muted-foreground">{t('form.noActivities')}</p>
        )}
        {plan.activities.map((activity, i) => {
          const rowKey = activityRowKeys.keys[i]
          const preset = options.activities.find((a) => a.label === activity.label)
          const activityEndInvalid =
            toDate(activity.end).getTime() <= toDate(activity.start).getTime()
          const activityEndErrorId = `${id}-${rowKey}-end-error`
          return (
            <fieldset key={rowKey} className="grid gap-3 rounded-lg border bg-background p-3">
              <legend className="px-1 font-medium">
                {t('form.activityNumber', { number: i + 1 })}
              </legend>
              <div className="flex items-end gap-2">
                <div className="grid flex-1 gap-1">
                  <Label htmlFor={`${id}-${rowKey}-type`} className="text-base">
                    {t('form.activity')}
                  </Label>
                  <select
                    ref={(el) => {
                      activityFirstRefs.current[rowKey] = el
                    }}
                    id={`${id}-${rowKey}-type`}
                    className={SELECT}
                    value={preset?.id ?? 'template'}
                    onChange={(e) => {
                      const chosen = options.activities.find((a) => a.id === e.target.value)
                      if (chosen) setActivity(i, { label: chosen.label, mets: chosen.mets })
                    }}
                  >
                    {!preset && (
                      <option value="template">{activityLabel(activity.label, t)}</option>
                    )}
                    {options.activities.map((a) => (
                      <option key={a.id} value={a.id}>
                        {t(`form.activities.${a.id}`, { defaultValue: a.label })}
                      </option>
                    ))}
                  </select>
                </div>
                <RemoveButton
                  label={t('form.removeActivity', { number: i + 1 })}
                  onClick={() => removeActivity(i)}
                />
              </div>
              <div className="grid gap-3">
                <DateTimeField
                  label={t('form.activityStart')}
                  context={activity.label}
                  value={activity.start}
                  planDate={plan.date}
                  onChange={(v) => setActivity(i, { start: v })}
                />
                <DateTimeField
                  label={t('form.activityEnd')}
                  context={activity.label}
                  value={activity.end}
                  planDate={plan.date}
                  invalid={activityEndInvalid}
                  describedBy={activityEndInvalid ? activityEndErrorId : undefined}
                  onChange={(v) => setActivity(i, { end: v })}
                />
              </div>
              <p className="text-muted-foreground">
                {t('form.intensity', { mets: formatNumber(activity.mets, language, 1) })}
              </p>
              {activityEndInvalid && (
                <p id={activityEndErrorId} role="alert" className="text-destructive">
                  {t('form.problems.activityEnd')}
                </p>
              )}
            </fieldset>
          )
        })}
      </Group>
    </form>
  )
}
