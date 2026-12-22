import { ChevronDown, CircleAlert, Footprints, Pill, Plus, Trash2, Utensils } from 'lucide-react'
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
import { COLOURS } from '@/charts/theme'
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
import { cn, NATIVE_SELECT } from '@/lib/utils'
import {
  activityLabel,
  formatEventRange,
  formatEventTime,
  isFastingDoseWithoutMeal,
  planSpansMultipleDays,
} from './plan'
import { type PlanItemKind, planDifferences } from './planDifferences'

// The plan form of the fasting plan simulator (docs/prd.md, Screen 3). The form edits a
// plan in the format of the API. Rozmarra never changes a plan by itself: every change
// comes from the doctor.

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
      return addedKey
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
            className={NATIVE_SELECT}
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
  icon,
  children,
  onAdd,
  addLabel,
  addButtonRef,
}: {
  title: string
  icon: ReactNode
  children: ReactNode
  onAdd: () => void
  addLabel: string
  addButtonRef: RefObject<HTMLButtonElement | null>
}) {
  return (
    <section className="grid gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-lg font-semibold [&>svg]:size-5">
          {icon}
          {title}
        </h3>
        <Button
          ref={addButtonRef}
          type="button"
          variant="ghost"
          className="text-base text-primary"
          onClick={onAdd}
        >
          <Plus aria-hidden />
          {addLabel}
        </Button>
      </div>
      {children}
    </section>
  )
}

/**
 * One entry of the plan. The closed row shows the time, the name and the amount, so that the
 * doctor reads the whole day at a glance. The fields open when the doctor wants to change them.
 */
function PlanRow({
  legend,
  time,
  name,
  details,
  differs,
  hasError,
  startsOpen,
  rowRef,
  caution,
  children,
}: {
  legend: string
  time?: string
  name: string
  details: (string | false | undefined)[]
  differs: boolean
  hasError: boolean
  startsOpen?: boolean
  rowRef?: (element: HTMLDetailsElement | null) => void
  caution?: ReactNode
  children: ReactNode
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDetailsElement>(null)

  // A new row opens with its first field ready, because the doctor has to fill it in.
  useEffect(() => {
    if (!startsOpen || !ref.current) return
    ref.current.open = true
    ref.current.querySelector<HTMLElement>('fieldset input, fieldset select')?.focus()
  }, [startsOpen])

  // A closed row must never hide a field that stops the test.
  useEffect(() => {
    if (hasError && ref.current) ref.current.open = true
  }, [hasError])

  return (
    <div
      className={cn(
        'overflow-clip rounded-xl bg-card ring-1 ring-border has-[summary:focus-visible]:ring-3 has-[summary:focus-visible]:ring-ring',
        hasError && 'ring-2 ring-destructive',
      )}
    >
      <details
        ref={(element) => {
          ref.current = element
          rowRef?.(element)
        }}
        className="group/row"
      >
        <summary className="flex min-h-12 cursor-pointer list-none items-start gap-3 px-3 py-2.5 outline-none hover:bg-primary-soft/50 [&::-webkit-details-marker]:hidden">
          {time && <span className="w-[5.25rem] shrink-0 tabular-nums">{time}</span>}
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="font-semibold">{name}</span>
            {details.filter(Boolean).map((detail) => (
              <span key={String(detail)} className="text-muted-foreground">
                {detail}
              </span>
            ))}
            {differs && (
              <span
                className="mt-0.5 w-fit rounded-md border-l-4 bg-secondary px-2 font-medium"
                style={{ borderColor: COLOURS.planB }}
              >
                {t('form.differsFromPlanA')}
              </span>
            )}
            {hasError && (
              <span className="flex items-center gap-1.5 font-medium text-destructive">
                <CircleAlert aria-hidden className="size-4 shrink-0" />
                {t('form.invalidValue')}
              </span>
            )}
          </span>
          <ChevronDown
            aria-hidden
            className="mt-0.5 size-5 shrink-0 text-muted-foreground transition-transform duration-200 ease-out-strong group-open/row:rotate-180"
          />
        </summary>
        <fieldset className="grid gap-4 border-t bg-parchment px-3 py-4">
          <legend className="sr-only">{legend}</legend>
          {children}
        </fieldset>
      </details>
      {caution}
    </div>
  )
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="outline"
      className="w-fit text-base text-destructive hover:text-destructive"
      onClick={onClick}
    >
      <Trash2 aria-hidden />
      {label}
    </Button>
  )
}

interface Props {
  plan: FastingPlan
  onChange: (plan: FastingPlan) => void
  options: PlanOptions
  // The other plan, when the form marks the entries that are not the same in it.
  comparedWith?: FastingPlan
}

export function PlanForm({ plan, onChange, options, comparedWith }: Props) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const id = useId()
  const set = (patch: Partial<FastingPlan>) => onChange({ ...plan, ...patch })

  const mealRowKeys = useRowKeys(plan.meals, 'meal')
  const medicineRowKeys = useRowKeys(plan.medicines, 'medicine')
  const activityRowKeys = useRowKeys(plan.activities, 'activity')

  const rowRefs = useRef<Record<string, HTMLDetailsElement | null>>({})
  const [addedRowKey, setAddedRowKey] = useState<string | null>(null)
  const [hiEditedRows, setHiEditedRows] = useState<Record<string, boolean>>({})
  const addMealButtonRef = useRef<HTMLButtonElement>(null)
  const addMedicineButtonRef = useRef<HTMLButtonElement>(null)
  const addActivityButtonRef = useRef<HTMLButtonElement>(null)

  const differences = comparedWith ? planDifferences(comparedWith, plan) : null
  const isDifferent = (kind: PlanItemKind, index: number) =>
    differences?.items.some((item) => item.kind === kind && item.indexB === index) ?? false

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

  /** Moves the focus to the row that takes the place of a removed row, or to the add button. */
  const focusAfterRemoval = (
    keysBefore: string[],
    index: number,
    addButtonRef: RefObject<HTMLButtonElement | null>,
  ) => {
    const remainingKeys = keysBefore.filter((_, k) => k !== index)
    const targetKey = remainingKeys[index] ?? remainingKeys[index - 1]
    window.setTimeout(() => {
      const summary = targetKey ? rowRefs.current[targetKey]?.querySelector('summary') : null
      ;(summary ?? addButtonRef.current)?.focus()
    }, 0)
  }

  const removeMeal = (index: number) => {
    const nextMeals = plan.meals.filter((_, k) => k !== index)
    focusAfterRemoval(mealRowKeys.keys, index, addMealButtonRef)
    mealRowKeys.markRemove(index, nextMeals)
    set({ meals: nextMeals })
  }

  const removeMedicine = (index: number) => {
    const nextMedicines = plan.medicines.filter((_, k) => k !== index)
    focusAfterRemoval(medicineRowKeys.keys, index, addMedicineButtonRef)
    medicineRowKeys.markRemove(index, nextMedicines)
    set({ medicines: nextMedicines })
  }

  const removeActivity = (index: number) => {
    const nextActivities = plan.activities.filter((_, k) => k !== index)
    focusAfterRemoval(activityRowKeys.keys, index, addActivityButtonRef)
    activityRowKeys.markRemove(index, nextActivities)
    set({ activities: nextActivities })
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

  // The day is stated only when it is not the day of the fast, which is the usual case.
  const otherDay = (iso: string) => {
    const offset = daysBetween(plan.date, splitDateTime(iso).date)
    if (offset === 0) return undefined
    return t(`form.dayOffset.${offset}`, {
      defaultValue: t('form.dayOffsetOther', { count: offset }),
    })
  }
  const keepRow = (rowKey: string) => (element: HTMLDetailsElement | null) => {
    rowRefs.current[rowKey] = element
  }

  return (
    <form className="grid gap-6 text-base" onSubmit={(e) => e.preventDefault()}>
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

      <PlanRow
        legend={t('form.fastTitle')}
        name={t('form.fastTitle')}
        details={[
          formatEventRange(plan.fast_start, plan.fast_end, plan.date, multiDay, language, t),
          plan.water_allowed ? t('form.waterAllowed') : t('form.waterNotAllowed'),
        ]}
        differs={Boolean(differences?.window || differences?.water)}
        hasError={fastEndInvalid}
      >
        <div className="grid gap-4">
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
      </PlanRow>

      <Group
        title={t('form.mealsTitle')}
        icon={<Utensils aria-hidden style={{ color: COLOURS.meal }} />}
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
          setAddedRowKey(mealRowKeys.markAdd(nextMeals))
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
            <PlanRow
              key={rowKey}
              rowRef={keepRow(rowKey)}
              legend={t('form.mealNumber', { number: i + 1 })}
              time={formatTime(meal.time, language)}
              name={contextLabel || t('form.mealNumber', { number: i + 1 })}
              details={[
                otherDay(meal.time),
                !carbsInvalid &&
                  t('form.carbsValue', {
                    carbs: formatNumber(meal.carbs_g, language),
                    unit: gramsUnit,
                  }),
                meal.breaks_fast && t('form.breaksFast'),
              ]}
              differs={isDifferent('meal', i)}
              hasError={carbsInvalid}
              startsOpen={rowKey === addedRowKey}
            >
              <div className="grid gap-1">
                <Label htmlFor={`${id}-${rowKey}-label`} className="text-base">
                  {t('form.mealLabel')}
                </Label>
                <Input
                  id={`${id}-${rowKey}-label`}
                  className="text-base md:text-base"
                  value={showHiLabel ? meal.label_hi : meal.label}
                  onChange={(e) => {
                    if (language === 'hi') {
                      setHiEditedRows((prev) => (prev[rowKey] ? prev : { ...prev, [rowKey]: true }))
                      setMeal(i, { label_hi: e.target.value })
                    } else {
                      setMeal(i, { label: e.target.value })
                    }
                  }}
                />
              </div>
              <div className="grid gap-4">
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
              <RemoveButton
                label={t('form.removeMeal', { number: i + 1 })}
                onClick={() => removeMeal(i)}
              />
            </PlanRow>
          )
        })}
      </Group>

      <Group
        title={t('form.medicinesTitle')}
        icon={<Pill aria-hidden style={{ color: COLOURS.medicine }} />}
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
          setAddedRowKey(medicineRowKeys.markAdd(nextMedicines))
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
            <PlanRow
              key={rowKey}
              rowRef={keepRow(rowKey)}
              legend={t('form.medicineNumber', { number: i + 1 })}
              time={formatTime(dose.time, language)}
              name={medicineName(dose.name)}
              details={[
                otherDay(dose.time),
                !doseNonPositive && `${formatNumber(dose.dose, language, 1)} ${unit}`,
              ]}
              differs={isDifferent('medicine', i)}
              hasError={doseInvalid}
              startsOpen={rowKey === addedRowKey}
              // The caution stays visible while the row is closed, because it concerns safety.
              caution={
                fastingDoseWarn && (
                  <p
                    role="note"
                    className="border-t border-amber-400 bg-amber-50 px-3 py-2 text-base text-amber-950"
                  >
                    {t('results.fastingDoseCaution', {
                      medicine: medicineName(dose.name),
                      time: formatEventTime(dose.time, plan.date, multiDay, language, t, 'sentence'),
                    })}
                  </p>
                )
              }
            >
              <div className="grid gap-1">
                <Label htmlFor={`${id}-${rowKey}-name`} className="text-base">
                  {t('form.medicine')}
                </Label>
                <select
                  id={`${id}-${rowKey}-name`}
                  className={NATIVE_SELECT}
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
              <div className="grid gap-4">
                <NumberField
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
              <RemoveButton
                label={t('form.removeMedicine', { number: i + 1, name: medicineName(dose.name) })}
                onClick={() => removeMedicine(i)}
              />
            </PlanRow>
          )
        })}
      </Group>

      <Group
        title={t('form.activitiesTitle')}
        icon={<Footprints aria-hidden style={{ color: COLOURS.activity }} />}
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
          setAddedRowKey(activityRowKeys.markAdd(nextActivities))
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
            <PlanRow
              key={rowKey}
              rowRef={keepRow(rowKey)}
              legend={t('form.activityNumber', { number: i + 1 })}
              time={formatTime(activity.start, language)}
              name={activityLabel(activity.label, t)}
              details={[
                otherDay(activity.start),
                !activityEndInvalid &&
                  formatEventRange(activity.start, activity.end, plan.date, false, language, t),
              ]}
              differs={isDifferent('activity', i)}
              hasError={activityEndInvalid}
              startsOpen={rowKey === addedRowKey}
            >
              <div className="grid gap-1">
                <Label htmlFor={`${id}-${rowKey}-type`} className="text-base">
                  {t('form.activity')}
                </Label>
                <select
                  id={`${id}-${rowKey}-type`}
                  className={NATIVE_SELECT}
                  value={preset?.id ?? 'template'}
                  onChange={(e) => {
                    const chosen = options.activities.find((a) => a.id === e.target.value)
                    if (chosen) setActivity(i, { label: chosen.label, mets: chosen.mets })
                  }}
                >
                  {!preset && <option value="template">{activityLabel(activity.label, t)}</option>}
                  {options.activities.map((a) => (
                    <option key={a.id} value={a.id}>
                      {t(`form.activities.${a.id}`, { defaultValue: a.label })}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-4">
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
              <RemoveButton
                label={t('form.removeActivity', { number: i + 1 })}
                onClick={() => removeActivity(i)}
              />
            </PlanRow>
          )
        })}
      </Group>
    </form>
  )
}
