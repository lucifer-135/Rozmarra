import type { Chance, Comparison, FastingPlan, PlannedMedicine, PlanOptions, Simulation } from '@/api/types'
import { glucoseAxisTop } from '@/charts/scale'
import { COLOURS } from '@/charts/theme'
import { daysBetween, formatNumber, formatTime, splitDateTime, toDate } from '@/lib/format'

// Helpers for the fasting plan simulator that are not components.

export type PlanKey = 'plan_a' | 'plan_b'
export const PLAN_COLOURS: Record<PlanKey, string> = {
  plan_a: COLOURS.planA,
  plan_b: COLOURS.planB,
}

/** Problems in a plan that the doctor must fix before Rozmarra can simulate it. */
export function planProblems(plan: FastingPlan, options: PlanOptions | undefined): string[] {
  const problems: string[] = []
  if (toDate(plan.fast_end).getTime() <= toDate(plan.fast_start).getTime()) {
    problems.push('fastEnd')
  }
  plan.medicines.forEach((m, i) => {
    const medicine = options?.medicines.find((o) => o.name === m.name)
    if (!Number.isFinite(m.dose) || m.dose <= 0 || (medicine && m.dose > medicine.max_single_dose)) {
      problems.push(`dose:${i}`)
    }
  })
  for (const meal of plan.meals) {
    if (!Number.isFinite(meal.carbs_g) || meal.carbs_g < 0) problems.push('carbs')
  }
  for (const a of plan.activities) {
    if (toDate(a.end).getTime() <= toDate(a.start).getTime()) problems.push('activityEnd')
  }
  return problems
}

const ACTIVITY_LABEL_KEYS: Record<string, string> = {
  'Walking at an ordinary pace': 'form.activities.walking',
  'Brisk walking': 'form.activities.brisk_walking',
  'Household work': 'form.activities.household_work',
  'Garba or dandiya dancing': 'form.activities.garba',
  'Evening puja and household work': 'form.activities.evening_puja',
  'Taraweeh night prayers': 'form.activities.taraweeh',
  'Evening arghya at the riverside': 'form.activities.evening_arghya',
}

export function activityLabel(label: string, t: (key: string) => string): string {
  const key = ACTIVITY_LABEL_KEYS[label]
  return key ? t(key) : label
}

function isSulfonylurea(name: string, options: PlanOptions | undefined): boolean {
  return options?.medicines.find((m) => m.name === name)?.medicine_class === 'sulfonylurea'
}

function isInsulinOrSulfonylurea(name: string, options: PlanOptions | undefined): boolean {
  const cls = options?.medicines.find((m) => m.name === name)?.medicine_class
  return cls === 'sulfonylurea' || Boolean(cls?.includes('insulin'))
}

/** Whether two plans have identical clinical content, ignoring plan name and approval fields. */
export function samePlanContent(first: FastingPlan, second: FastingPlan): boolean {
  const strip = (plan: FastingPlan) => {
    const {
      plan_name: _name,
      status: _status,
      approved_by: _by,
      approved_on: _on,
      approved_contact: _contact,
      ...rest
    } = plan
    return JSON.stringify(rest)
  }
  return strip(first) === strip(second)
}

/** Whether a plan changes any sulfonylurea dose or time compared with the usual plan. */
export function hasSulfonylureaChange(
  plan: FastingPlan,
  usualPlan: FastingPlan,
  options: PlanOptions | undefined,
): boolean {
  const planSUs = plan.medicines.filter((m) => isSulfonylurea(m.name, options))
  for (const dose of planSUs) {
    if (
      dose.usual_dose == null ||
      dose.usual_time == null ||
      dose.dose !== dose.usual_dose ||
      dose.time.slice(0, 16) !== dose.usual_time.slice(0, 16)
    ) {
      return true
    }
  }
  const usualSUs = usualPlan.medicines.filter((m) => isSulfonylurea(m.name, options))
  if (planSUs.length !== usualSUs.length) return true
  const signature = (list: PlannedMedicine[]) =>
    list
      .map((m) => `${m.name}|${m.usual_dose ?? m.dose}`)
      .sort()
      .join(';')
  return signature(planSUs) !== signature(usualSUs)
}

/**
 * Whether an insulin or sulfonylurea dose falls inside the fasting window with no meal in the
 * 2 hours before it.
 */
export function isFastingDoseWithoutMeal(
  dose: PlannedMedicine,
  plan: Pick<FastingPlan, 'fast_start' | 'fast_end' | 'meals'>,
  options: PlanOptions | undefined,
): boolean {
  if (!isInsulinOrSulfonylurea(dose.name, options)) return false
  const doseMs = toDate(dose.time).getTime()
  const fastStartMs = toDate(plan.fast_start).getTime()
  const fastEndMs = toDate(plan.fast_end).getTime()
  if (doseMs < fastStartMs || doseMs >= fastEndMs) return false
  const twoHoursMs = 2 * 3_600_000
  return !plan.meals.some((meal) => {
    const mealMs = toDate(meal.time).getTime()
    return mealMs >= doseMs - twoHoursMs && mealMs <= doseMs
  })
}

export function planSpansMultipleDays(
  planDate: string,
  timestamps: readonly string[],
): boolean {
  const dates = new Set([planDate, ...timestamps.map((ts) => splitDateTime(ts).date)])
  return dates.size > 1
}

export function formatEventTime(
  iso: string,
  planDate: string,
  multiDay: boolean,
  language: string,
  t: (key: string, options?: Record<string, unknown>) => string,
  // A list label reads "Day of the fast, 8:00 am"; inside a sentence the same time reads
  // "8:00 am on the day of the fast", so that sentences such as "at about ..." stay grammatical.
  style: 'list' | 'sentence' = 'list',
): string {
  const clock = formatTime(iso, language)
  if (!multiDay) return clock
  const offset = daysBetween(planDate, splitDateTime(iso).date)
  if (style === 'sentence') {
    const day = t(`form.dayOffsetSentence.${offset}`, {
      defaultValue: t('form.dayOffsetSentenceOther', { count: offset }),
    })
    return t('results.timeOnDay', { day, time: clock })
  }
  const day = t(`form.dayOffset.${offset}`, {
    defaultValue: t('form.dayOffsetOther', { count: offset }),
  })
  return t('results.dayAndTime', { day, time: clock })
}

export function formatEventRange(
  start: string,
  end: string,
  planDate: string,
  multiDay: boolean,
  language: string,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (!multiDay) {
    return t('results.fromTo', {
      from: formatTime(start, language),
      to: formatTime(end, language),
    })
  }
  const startDate = splitDateTime(start).date
  const endDate = splitDateTime(end).date
  if (startDate === endDate) {
    const offset = daysBetween(planDate, startDate)
    const day = t(`form.dayOffset.${offset}`, {
      defaultValue: t('form.dayOffsetOther', { count: offset }),
    })
    return t('results.dayAndTime', {
      day,
      time: t('results.fromTo', {
        from: formatTime(start, language),
        to: formatTime(end, language),
      }),
    })
  }
  return t('results.fromTo', {
    from: formatEventTime(start, planDate, true, language, t),
    to: formatEventTime(end, planDate, true, language, t),
  })
}

function withoutSulfonylureas(plan: FastingPlan, options: PlanOptions | undefined): string {
  const {
    plan_name: _planName,
    status: _status,
    approved_by: _approvedBy,
    approved_on: _approvedOn,
    approved_contact: _approvedContact,
    notes: _notes,
    ...rest
  } = plan
  return JSON.stringify({
    ...rest,
    medicines: rest.medicines.filter((m) => !isSulfonylurea(m.name, options)),
  })
}

function sulfonylureaDoses(
  plan: FastingPlan,
  options: PlanOptions | undefined,
): Record<string, Record<string, number>> {
  const doses: Record<string, Record<string, number>> = {}
  for (const dose of plan.medicines) {
    if (isSulfonylurea(dose.name, options) && Number.isFinite(dose.dose) && dose.dose > 0) {
      const timeKey = dose.time.slice(0, 16)
      doses[dose.name] ??= {}
      doses[dose.name][timeKey] = (doses[dose.name][timeKey] ?? 0) + dose.dose
    }
  }
  return doses
}

function sameDoseMap(
  a: Record<string, Record<string, number>>,
  b: Record<string, Record<string, number>>,
): boolean {
  const names = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const name of names) {
    const aTimes = a[name] ?? {}
    const bTimes = b[name] ?? {}
    const times = new Set([...Object.keys(aTimes), ...Object.keys(bTimes)])
    for (const time of times) {
      if (aTimes[time] !== bTimes[time]) return false
    }
  }
  return true
}

/**
 * Whether the only difference between two plans is the dose of one or more sulfonylureas.
 * Mirrors backend `differs_only_in_sulfonylurea_dose` so the doctor sees the limit before submitting.
 */
export function differsOnlyInSulfonylureaDose(
  first: FastingPlan,
  second: FastingPlan,
  options: PlanOptions | undefined,
): boolean {
  if (withoutSulfonylureas(first, options) !== withoutSulfonylureas(second, options)) {
    return false
  }
  const a = sulfonylureaDoses(first, options)
  const b = sulfonylureaDoses(second, options)
  if (sameDoseMap(a, b)) return false
  const names = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const name of names) {
    const timesA = Object.keys(a[name] ?? {})
    const timesB = Object.keys(b[name] ?? {})
    const aSubsetB = timesA.every((time) => timesB.includes(time))
    const bSubsetA = timesB.every((time) => timesA.includes(time))
    if (!aSubsetB && !bSubsetA) return false
  }
  return true
}

export interface ComparisonSummary {
  lowest: string
  high: string
  tradeOff: string
}

/**
 * The sentences that sum up the comparison: the lowest predicted glucose of each plan, the
 * chance of high blood sugar after the fast is broken, and a trade-off when one plan lowers the
 * chance of low blood sugar but raises the chance of high blood sugar. A part is empty when it
 * does not apply.
 */
export function comparisonSummary(
  comparison: Comparison,
  t: (key: string, options?: Record<string, unknown>) => string,
  language: string,
  chanceText: (chance: Chance) => string,
): ComparisonSummary {
  const lowest = (s: Simulation, key: string) =>
    s.summary.lowest_glucose_time
      ? t(key, {
          value: formatNumber(s.summary.lowest_glucose_mg_dl, language),
          time: formatTime(s.summary.lowest_glucose_time, language),
        })
      : ''
  const high = (s: Simulation, key: string) =>
    s.summary.chance_of_high_after_fast
      ? t(key, { chance: chanceText(s.summary.chance_of_high_after_fast) })
      : ''
  const a = comparison.plan_a.summary
  const b = comparison.plan_b.summary
  let tradeOff = ''
  if (a.chance_of_high_after_fast && b.chance_of_high_after_fast) {
    const lowA = a.chance_of_low_during_fast.value
    const lowB = b.chance_of_low_during_fast.value
    const highA = a.chance_of_high_after_fast.value
    const highB = b.chance_of_high_after_fast.value
    const plan: PlanKey | null =
      lowB < lowA && highB > highA ? 'plan_b' : lowA < lowB && highA > highB ? 'plan_a' : null
    if (plan) tradeOff = t('results.tradeOff', { plan: t(`simulator.tab.${plan}`) })
  }
  const joined = (...sentences: string[]) => sentences.filter(Boolean).join(' ')
  return {
    lowest: joined(
      lowest(comparison.plan_a, 'results.sentenceA'),
      lowest(comparison.plan_b, 'results.sentenceB'),
    ),
    high: joined(
      high(comparison.plan_a, 'results.highA'),
      high(comparison.plan_b, 'results.highB'),
    ),
    tradeOff,
  }
}

/** The common time range and glucose range of the two charts, so that they compare fairly. */
export function sharedScale(comparison: Comparison) {
  const sims = [comparison.plan_a, comparison.plan_b]
  const times = sims.flatMap((s) => [s.curve.times[0], s.curve.times[s.curve.times.length - 1]])
  const sorted = [...times].sort((a, b) => toDate(a).getTime() - toDate(b).getTime())
  const highest = Math.max(
    ...sims.flatMap((s) => [...s.curve.p90, ...(s.curve.average_patient ?? [])].map((v) => v ?? 0)),
  )
  return {
    start: sorted[0],
    end: sorted[sorted.length - 1],
    yMax: glucoseAxisTop(highest),
  }
}
