import { ChevronDown, Droplets, Footprints, Pill, TriangleAlert, Utensils } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Chance, Comparison, FastingPlan, PlanOptions, Simulation } from '@/api/types'
import {
  type ChartEvent,
  type ChartWindow,
  GlucoseChart,
  type GlucoseLine,
} from '@/charts/GlucoseChart'
import { COLOURS } from '@/charts/theme'
import { ChanceBadge } from '@/components/badges'
import { Lede } from '@/components/LearnMore'
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatNumber, formatTime, toDate } from '@/lib/format'
import { useMediaQuery } from '@/lib/hooks'
import {
  activityLabel,
  formatEventRange,
  formatEventTime,
  isFastingDoseWithoutMeal,
  PLAN_COLOURS,
  type PlanKey,
  planSpansMultipleDays,
} from './plan'
import { type ItemDifference, planDifferences } from './planDifferences'

const PLAN_KEYS: PlanKey[] = ['plan_a', 'plan_b']
// The results are narrow on a phone, and on a small laptop where they stand beside the form.
const NARROW_RESULTS = '(max-width: 767px), (min-width: 1024px) and (max-width: 1279px)'
export const RESULT_CARD = 'grid gap-4 rounded-2xl bg-card p-4 ring-1 ring-border sm:p-5'

/** A short line in the plan colour, used beside the plan name as a key. */
export function PlanKeyLine({ plan }: { plan: PlanKey }) {
  return (
    <span
      aria-hidden
      className="inline-block h-1 w-6 shrink-0 rounded-full"
      style={{ backgroundColor: PLAN_COLOURS[plan] }}
    />
  )
}

function simulationSpansDays(simulation: Simulation): boolean {
  const markers = simulation.markers
  return planSpansMultipleDays(simulation.plan.date, [
    markers.fast.start,
    markers.fast.end,
    ...markers.meals.map((meal) => meal.time),
    ...markers.medicines.map((dose) => dose.time),
    ...markers.activities.flatMap((activity) => [activity.start, activity.end]),
  ])
}

/** A chance as words, with a bar in the colour of the plan, so that two plans compare at a glance. */
function ChanceWithBar({ chance, plan }: { chance: Chance; plan: PlanKey }) {
  return (
    <div className="grid max-w-64 gap-2">
      <ChanceBadge chance={chance} />
      <span aria-hidden className="block h-2 overflow-hidden rounded-full bg-secondary">
        <span
          className="block h-full min-w-1 rounded-full"
          style={{ width: `${chance.percent}%`, backgroundColor: PLAN_COLOURS[plan] }}
        />
      </span>
    </div>
  )
}

/** The table that compares the two plans. It is also the text version of the two charts. */
export function ComparisonTable({ comparison }: { comparison: Comparison }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const isPhone = useMediaQuery(NARROW_RESULTS, false)
  const multiDay = PLAN_KEYS.some((key) => simulationSpansDays(comparison[key]))
  const lowest = (s: Simulation) =>
    s.summary.lowest_glucose_time
      ? t('results.lowestAt', {
          value: formatNumber(s.summary.lowest_glucose_mg_dl, language),
          time: formatEventTime(
            s.summary.lowest_glucose_time,
            s.plan.date,
            multiDay,
            language,
            t,
            'sentence',
          ),
        })
      : `${formatNumber(s.summary.lowest_glucose_mg_dl, language)} mg/dL`
  const rows: [string, (key: PlanKey) => ReactNode][] = [
    [
      t('results.chanceOfLow'),
      (key) => (
        <ChanceWithBar chance={comparison[key].summary.chance_of_low_during_fast} plan={key} />
      ),
    ],
    [t('results.lowest'), (key) => lowest(comparison[key])],
    [
      t('results.minutesBelow70'),
      (key) => t('results.minutes', { count: comparison[key].summary.expected_minutes_below_70 }),
    ],
    [
      t('results.chanceOfHigh'),
      (key) => {
        const chance = comparison[key].summary.chance_of_high_after_fast
        return chance ? <ChanceWithBar chance={chance} plan={key} /> : t('results.noBreakingMeal')
      },
    ],
  ]
  if (isPhone) {
    return (
      <div className="grid gap-3">
        <p className="text-base text-muted-foreground">{t('results.tableCaption')}</p>
        {rows.map(([label, cell]) => (
          <div key={label} className="grid gap-2 border-t pt-3">
            <p className="font-medium text-muted-foreground">{label}</p>
            <div className="grid grid-cols-2 gap-4">
              {PLAN_KEYS.map((key) => (
                <div key={key} className="grid content-start gap-1">
                  <p className="flex items-center gap-2 font-medium">
                    <PlanKeyLine plan={key} />
                    {t(`simulator.tab.${key}`)}
                  </p>
                  <div className="font-semibold">{cell(key)}</div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    )
  }
  return (
    <Table className="table-fixed text-base">
      <TableCaption className="text-left text-base">{t('results.tableCaption')}</TableCaption>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-[30%] text-base">
            <span className="sr-only">{t('results.measure')}</span>
          </TableHead>
          {PLAN_KEYS.map((key) => (
            <TableHead key={key} className="py-2 text-base font-semibold whitespace-normal text-foreground">
              <span className="flex items-center gap-2">
                <PlanKeyLine plan={key} />
                {comparison[key].plan.plan_name}
              </span>
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(([label, cell]) => (
          <TableRow key={label} className="hover:bg-transparent">
            <TableHead
              scope="row"
              className="py-3 align-top text-base font-normal whitespace-normal text-muted-foreground"
            >
              {label}
            </TableHead>
            {PLAN_KEYS.map((key) => (
              <TableCell key={key} className="py-3 align-top font-semibold whitespace-normal">
                {cell(key)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** The changes that the doctor made in Plan B, so that a result can be read against its cause. */
export function PlanChanges({
  comparison,
  options,
}: {
  comparison: Comparison
  options: PlanOptions
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const isPhone = useMediaQuery(NARROW_RESULTS, false)
  const titleId = useId()
  const planA = comparison.plan_a.plan
  const planB = comparison.plan_b.plan
  const differences = planDifferences(planA, planB)
  const multiDay = PLAN_KEYS.some((key) => simulationSpansDays(comparison[key]))

  const timeText = (iso: string, plan: FastingPlan) =>
    formatEventTime(iso, plan.date, multiDay, language, t)
  const rangeText = (start: string, end: string, plan: FastingPlan) =>
    formatEventRange(start, end, plan.date, multiDay, language, t)

  const nameOf = (item: ItemDifference): string => {
    const [plan, index] =
      item.indexB !== null ? [planB, item.indexB] : [planA, item.indexA as number]
    if (item.kind === 'meal') {
      const meal = plan.meals[index]
      return language === 'hi' && meal.label_hi ? meal.label_hi : meal.label
    }
    if (item.kind === 'activity') return activityLabel(plan.activities[index].label, t)
    const name = plan.medicines[index].name
    const medicine = options.medicines.find((option) => option.name === name)
    if (!medicine) return name
    return language === 'hi' ? medicine.display_name_hi : medicine.display_name
  }

  const contentOf = (item: ItemDifference, plan: FastingPlan, index: number | null): string => {
    if (index === null) return t('results.notInPlan')
    if (item.kind === 'activity') {
      const activity = plan.activities[index]
      return rangeText(activity.start, activity.end, plan)
    }
    if (item.kind === 'medicine') {
      const dose = plan.medicines[index]
      const unit = options.medicines.find((option) => option.name === dose.name)?.unit ?? ''
      const amount = `${formatNumber(dose.dose, language, 1)} ${t(`units.${unit}`, { defaultValue: unit })}`
      return `${amount}, ${timeText(dose.time, plan)}`
    }
    const meal = plan.meals[index]
    const amount = t('form.carbsValue', {
      carbs: formatNumber(meal.carbs_g, language),
      unit: t('units.g'),
    })
    const food = t(`form.food.${meal.food_category}`)
    return `${amount}, ${timeText(meal.time, plan)}. ${food}.`
  }

  const waterText = (plan: FastingPlan) =>
    t(plan.water_allowed ? 'results.waterAllowed' : 'results.waterNotAllowed')
  const rows: { key: string; name: string; a: string; b: string }[] = [
    ...(differences.window
      ? [
          {
            key: 'window',
            name: t('form.fastTitle'),
            a: rangeText(planA.fast_start, planA.fast_end, planA),
            b: rangeText(planB.fast_start, planB.fast_end, planB),
          },
        ]
      : []),
    ...(differences.water
      ? [
          {
            key: 'water',
            name: t('results.waterDuringFast'),
            a: waterText(planA),
            b: waterText(planB),
          },
        ]
      : []),
    ...differences.items.map((item) => ({
      key: `${item.kind}-${item.indexA}-${item.indexB}`,
      name: nameOf(item),
      a: contentOf(item, planA, item.indexA),
      b: contentOf(item, planB, item.indexB),
    })),
  ]
  if (rows.length === 0) return null

  return (
    <section className={RESULT_CARD}>
      <div className="grid gap-1">
        <h3 id={titleId} className="text-lg font-semibold">
          {t('results.changesTitle')}
        </h3>
        <p className="text-base text-muted-foreground">{t('results.changesCaption')}</p>
      </div>
      {isPhone ? (
        <dl className="grid text-base">
          {rows.map((row) => (
            <div key={row.key} className="grid grid-cols-2 gap-x-4 gap-y-1 border-t py-3">
              <dt className="col-span-2 font-semibold">{row.name}</dt>
              {PLAN_KEYS.map((key) => (
                <dd key={key}>
                  <span className="block text-muted-foreground">{t(`simulator.tab.${key}`)}</span>
                  {key === 'plan_a' ? row.a : row.b}
                </dd>
              ))}
            </div>
          ))}
        </dl>
      ) : (
        <Table aria-labelledby={titleId} className="table-fixed text-base">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="text-base whitespace-normal">{t('results.changedItem')}</TableHead>
              {PLAN_KEYS.map((key) => (
                <TableHead key={key} className="text-base whitespace-normal">
                  {t(`simulator.tab.${key}`)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.key} className="hover:bg-transparent">
                <TableHead
                  scope="row"
                  className="py-2.5 align-top text-base font-semibold break-words whitespace-normal text-foreground"
                >
                  {row.name}
                </TableHead>
                <TableCell className="py-2.5 align-top whitespace-normal text-muted-foreground">
                  {row.a}
                </TableCell>
                <TableCell className="py-2.5 align-top font-medium whitespace-normal">
                  {row.b}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  )
}

function CautionItem({
  icon,
  title,
  children,
}: {
  icon: ReactNode
  title?: string
  children: ReactNode
}) {
  return (
    <div role="note" className="flex gap-3 border-t border-amber-300 pt-3 [&>svg]:mt-1 [&>svg]:size-5 [&>svg]:shrink-0">
      {icon}
      <div className="grid gap-1">
        {title && <h4 className="font-semibold">{title}</h4>}
        {children}
      </div>
    </div>
  )
}

/** Every caution about the tested plans in one place, so that the doctor reviews them together. */
export function PlanCautions({
  comparison,
  options,
  sulfonylureaChanged,
}: {
  comparison: Comparison
  options: PlanOptions
  sulfonylureaChanged: boolean
}) {
  const { t, i18n } = useTranslation()
  const hasFastingDose = PLAN_KEYS.some(
    (key) => simulationFastingDoseCautions(comparison[key], options, i18n.language, t).length > 0,
  )
  const hasDehydration = PLAN_KEYS.some((key) => comparison[key].dehydration_caution)
  if (!sulfonylureaChanged && !hasFastingDose && !hasDehydration) return null
  return (
    <section className="grid gap-3 rounded-2xl bg-amber-50 p-4 text-base text-amber-950 ring-1 ring-amber-400 sm:p-5">
      <h3 className="text-lg font-semibold">{t('results.cautionsTitle')}</h3>
      {sulfonylureaChanged && (
        <CautionItem icon={<TriangleAlert aria-hidden />}>
          <p>{t('results.sulfonylureaChangedAlert')}</p>
        </CautionItem>
      )}
      <FastingDoseCautions comparison={comparison} options={options} />
      <DehydrationCaution comparison={comparison} />
    </section>
  )
}

function DehydrationCaution({ comparison }: { comparison: Comparison }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const which = (['plan_a', 'plan_b'] as PlanKey[]).filter((k) => comparison[k].dehydration_caution)
  if (which.length === 0) return null
  const caution = comparison[which[0]].dehydration_caution!
  const messageParams: Record<string, unknown> = { ...(caution.params ?? {}) }
  if (typeof caution.params?.fast_hours === 'number') {
    messageParams.fast_hours = formatNumber(caution.params.fast_hours, language, 1)
  }
  const message = caution.code
    ? t(`results.cautionMessages.${caution.code}`, {
        ...messageParams,
        defaultValue: caution.message,
      })
    : caution.message

  const reasonText = (item: NonNullable<typeof caution.reason_items>[number]) => {
    const params = item.params ?? {}
    const formatted: Record<string, unknown> = { ...params }
    if (params.display_name || params.display_name_hi || params.medicine) {
      formatted.medicine =
        language === 'hi'
          ? String(params.display_name_hi ?? params.display_name ?? params.medicine ?? '')
          : String(params.display_name ?? params.medicine ?? '').toLowerCase()
    }
    if (typeof params.egfr === 'number') {
      formatted.egfr = formatNumber(params.egfr, language, 1)
    }
    if (typeof params.age === 'number') {
      formatted.age = formatNumber(params.age, language, 1)
    }
    return t(`results.cautionReasons.${item.code}`, {
      ...formatted,
      defaultValue: item.text,
    })
  }

  const reasons = caution.reason_items?.length
    ? caution.reason_items.map((item) => ({ key: `${item.code}:${item.text}`, text: reasonText(item) }))
    : caution.reasons.map((r) => ({ key: r, text: r }))

  return (
    <CautionItem icon={<Droplets aria-hidden />} title={t('results.cautionTitle')}>
      <p>
        {which.length === 2
          ? t('results.cautionBoth')
          : t('results.cautionOne', { plan: comparison[which[0]].plan.plan_name })}
      </p>
      <p>{message}</p>
      <ul className="list-disc pl-5">
        {reasons.map((r) => (
          <li key={r.key}>{r.text}</li>
        ))}
      </ul>
    </CautionItem>
  )
}

interface PlanChartEvent extends ChartEvent {
  // The caution panel explains why the doctor should review the event.
  needsReview?: boolean
}

function simulationFastingDoseCautions(
  simulation: Simulation,
  options: PlanOptions | undefined,
  language: string,
  t: (k: string, o?: Record<string, unknown>) => string,
): string[] {
  const m = simulation.markers
  const multiDay = planSpansMultipleDays(simulation.plan.date, [
    m.fast.start,
    m.fast.end,
    ...m.meals.map((meal) => meal.time),
    ...m.medicines.map((d) => d.time),
    ...m.activities.flatMap((a) => [a.start, a.end]),
  ])
  const fastPlan = {
    fast_start: m.fast.start,
    fast_end: m.fast.end,
    meals: m.meals.map((meal) => ({
      ...meal,
      food_category: meal.food_category,
    })),
  }
  const cautions: string[] = []
  for (const d of m.medicines) {
    const flagged = isFastingDoseWithoutMeal(
      { name: d.name, dose: d.dose, time: d.time, usual_dose: d.usual_dose, usual_time: null },
      fastPlan,
      options,
    )
    if (flagged) {
      const name = language === 'hi' ? d.display_name_hi : d.display_name
      const time = formatEventTime(d.time, simulation.plan.date, multiDay, language, t, 'sentence')
      cautions.push(t('results.fastingDoseCaution', { medicine: name, time }))
    }
  }
  return cautions
}

function FastingDoseCautions({
  comparison,
  options,
}: {
  comparison: Comparison
  options: PlanOptions | undefined
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  // A caution that is the same for both plans appears once and names the plans that it concerns.
  const plansByMessage = new Map<string, PlanKey[]>()
  for (const key of PLAN_KEYS) {
    const messages = simulationFastingDoseCautions(comparison[key], options, language, t)
    for (const message of new Set(messages)) {
      plansByMessage.set(message, [...(plansByMessage.get(message) ?? []), key])
    }
  }
  if (plansByMessage.size === 0) return null
  return (
    <CautionItem icon={<TriangleAlert aria-hidden />} title={t('results.fastingDoseCautionTitle')}>
      <ul className="grid gap-2">
        {[...plansByMessage].map(([message, keys]) => (
          <li key={message} className="grid gap-1">
            <p>{message}</p>
            <p>
              {keys.length === PLAN_KEYS.length
                ? t('results.cautionBoth')
                : t('results.cautionOne', { plan: comparison[keys[0]].plan.plan_name })}
            </p>
          </li>
        ))}
      </ul>
    </CautionItem>
  )
}

function chartEvents(
  simulation: Simulation,
  language: string,
  t: (k: string, o?: Record<string, unknown>) => string,
  options?: PlanOptions,
): PlanChartEvent[] {
  const m = simulation.markers
  const unit = (u: string) => t(`units.${u}`, { defaultValue: u })
  const gramsUnit = unit('g')
  const fastPlan = {
    fast_start: m.fast.start,
    fast_end: m.fast.end,
    meals: m.meals,
  }
  return [
    ...m.meals.map((meal) => {
      const label = language === 'hi' && meal.label_hi ? meal.label_hi : meal.label
      return {
        kind: 'meal' as const,
        start: meal.time,
        label: t('results.mealEvent', {
          label,
          carbs: formatNumber(meal.carbs_g, language),
          unit: gramsUnit,
        }),
        short: `${formatNumber(meal.carbs_g, language)} ${gramsUnit}`,
      }
    }),
    ...m.medicines.map((d) => {
      const name = language === 'hi' ? d.display_name_hi : d.display_name
      const dose = `${formatNumber(d.dose, language, 1)} ${unit(d.unit)}`
      const flagged = isFastingDoseWithoutMeal(
        { name: d.name, dose: d.dose, time: d.time, usual_dose: d.usual_dose, usual_time: null },
        fastPlan,
        options,
      )
      return {
        kind: 'medicine' as const,
        start: d.time,
        label: d.changed ? t('results.medicineChanged', { name, dose }) : `${name} ${dose}`,
        short: `${name} ${dose}`,
        needsReview: flagged,
      }
    }),
    ...m.activities.map((a) => ({
      kind: 'activity' as const,
      start: a.start,
      end: a.end,
      label: t('results.activityEvent', {
        label: activityLabel(a.label, t),
        mets: formatNumber(a.mets, language, 1),
      }),
    })),
  ]
}

const EVENT_ICONS = { meal: Utensils, medicine: Pill, activity: Footprints } as const
const EVENT_COLOURS = {
  meal: COLOURS.meal,
  medicine: COLOURS.medicine,
  activity: COLOURS.activity,
} as const

/** The day of one plan in time order. Everything that happens at one time shares one row. */
function EventList({
  events,
  planDate,
  multiDay,
}: {
  events: PlanChartEvent[]
  planDate: string
  multiDay: boolean
}) {
  const { t, i18n } = useTranslation()
  const sorted = [...events].sort((a, b) => toDate(a.start).getTime() - toDate(b.start).getTime())
  const byTime = new Map<string, PlanChartEvent[]>()
  for (const event of sorted) {
    const time = event.end
      ? formatEventRange(event.start, event.end, planDate, multiDay, i18n.language, t)
      : formatEventTime(event.start, planDate, multiDay, i18n.language, t)
    byTime.set(time, [...(byTime.get(time) ?? []), event])
  }
  return (
    <ol className="grid text-base">
      {[...byTime].map(([time, group]) => (
        <li
          key={time}
          className="grid grid-cols-[5.5rem_minmax(0,1fr)] sm:grid-cols-[7rem_minmax(0,1fr)] gap-x-3 border-t py-2.5 first:border-t-0"
        >
          <span className="tabular-nums text-muted-foreground">{time}</span>
          <div className="grid gap-1.5">
            {group.map((event, index) => {
              const Icon = EVENT_ICONS[event.kind]
              return (
                <div key={index} className="grid gap-1">
                  <p className="flex items-start gap-2">
                    <Icon
                      aria-hidden
                      className="mt-1 size-4 shrink-0"
                      style={{ color: EVENT_COLOURS[event.kind] }}
                    />
                    <span>
                      <span className="sr-only">{t(`chart.strip.${event.kind}`)}: </span>
                      {event.label}
                    </span>
                  </p>
                  {event.needsReview && (
                    <p className="flex w-fit items-center gap-1.5 rounded-md bg-amber-50 px-2 font-medium text-amber-950 ring-1 ring-amber-400">
                      <TriangleAlert aria-hidden className="size-4 shrink-0" />
                      {t('patients.reviewBadge')}
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        </li>
      ))}
    </ol>
  )
}

function fastWindow(
  simulation: Simulation,
  t: (k: string, o?: Record<string, unknown>) => string,
): ChartWindow {
  const fast = simulation.markers.fast
  return {
    start: fast.start,
    end: fast.end,
    label: fast.water_allowed ? t('chart.fastWithWater') : t('chart.fastWithoutWater'),
  }
}

/**
 * Both plans on one chart, so that the doctor compares them without scrolling. Events that the
 * two plans share appear once in the strip. An event that only one plan has names that plan.
 */
export function BothPlansChart({
  comparison,
  yMax,
  start,
  end,
}: {
  comparison: Comparison
  yMax: number
  start: string
  end: string
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const planLabel = (key: PlanKey) => t(`simulator.tab.${key}`)

  const lines: GlucoseLine[] = PLAN_KEYS.map((key) => {
    const simulation = comparison[key]
    const summary = simulation.summary
    return {
      id: `${key}-both`,
      name: t('chart.planMedian', { plan: planLabel(key) }),
      times: simulation.curve.times,
      values: simulation.curve.p50,
      colour: PLAN_COLOURS[key],
      style: 'solid',
      labelLowest: true,
      lowest: summary.lowest_glucose_time
        ? { value: summary.lowest_glucose_mg_dl, time: summary.lowest_glucose_time }
        : undefined,
      band: {
        name: t('chart.planBand', { plan: planLabel(key) }),
        lower: simulation.curve.p10,
        upper: simulation.curve.p90,
      },
    }
  })

  const eventKey = (e: ChartEvent) => `${e.kind}|${e.start}|${e.end ?? ''}|${e.label}`
  const [eventsA, eventsB] = PLAN_KEYS.map((key) => chartEvents(comparison[key], language, t))
  const keysA = new Set(eventsA.map(eventKey))
  const keysB = new Set(eventsB.map(eventKey))
  const onlyIn = (e: ChartEvent, key: PlanKey): ChartEvent => ({
    ...e,
    label: t('results.onlyIn', { plan: planLabel(key), label: e.label }),
  })
  const events = [
    ...eventsA.map((e) => (keysB.has(eventKey(e)) ? e : onlyIn(e, 'plan_a'))),
    ...eventsB.filter((e) => !keysA.has(eventKey(e))).map((e) => onlyIn(e, 'plan_b')),
  ]

  const windowA = fastWindow(comparison.plan_a, t)
  const windowB = fastWindow(comparison.plan_b, t)
  const sameWindow = windowA.start === windowB.start && windowA.end === windowB.end
  const lowestText = (key: PlanKey) =>
    formatNumber(comparison[key].summary.lowest_glucose_mg_dl, language)

  return (
    <section className={RESULT_CARD}>
      <div className="grid gap-1">
        <h3 className="text-lg font-semibold">{t('results.combinedTitle')}</h3>
        <Lede text={t('results.combinedDescription')} />
      </div>
      <GlucoseChart
        height={380}
        yMax={yMax}
        start={start}
        end={end}
        lines={lines}
        windows={sameWindow ? [windowA] : [windowA, windowB]}
        events={events}
        summary={t('results.combinedSummary', {
          planA: comparison.plan_a.plan.plan_name,
          planB: comparison.plan_b.plan.plan_name,
          lowestA: lowestText('plan_a'),
          lowestB: lowestText('plan_b'),
        })}
      />
    </section>
  )
}

/**
 * One plan as a day in time order. Its own chart, with the average patient, opens on request,
 * because the combined chart above already compares the two plans.
 */
export function PlanDay({
  planKey,
  simulation,
  yMax,
  start,
  end,
  options,
}: {
  planKey: PlanKey
  simulation: Simulation
  yMax: number
  start: string
  end: string
  options?: PlanOptions
}) {
  const { t, i18n } = useTranslation()
  const plan = simulation.plan
  const events = chartEvents(simulation, i18n.language, t, options)
  const multiDay = simulationSpansDays(simulation)
  const window = fastWindow(simulation, t)
  const [showChart, setShowChart] = useState(false)
  return (
    // A plan takes the whole width while its chart is open, so that the chart stays readable.
    <section
      className="grid content-start gap-3 rounded-2xl border-t-4 bg-card p-4 ring-1 ring-border has-[details[open]]:col-span-full sm:p-5"
      style={{ borderTopColor: PLAN_COLOURS[planKey] }}
    >
      <h3 className="text-lg font-semibold">{plan.plan_name}</h3>
      <p className="rounded-lg bg-fast-soft px-3 py-2 text-base font-medium text-fast">
        {t('results.fastingWindow', {
          window: window.label,
          range: formatEventRange(window.start, window.end, plan.date, multiDay, i18n.language, t),
        })}
      </p>
      <EventList events={events} planDate={plan.date} multiDay={multiDay} />
      <details className="group/chart" onToggle={(e) => setShowChart(e.currentTarget.open)}>
        <summary className="inline-flex w-fit cursor-pointer list-none items-start gap-1 rounded-md py-1 text-base font-medium text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          {t('results.showDetail')}
          <ChevronDown
            aria-hidden
            className="mt-1 size-4 shrink-0 transition-transform duration-200 ease-out-strong group-open/chart:rotate-180"
          />
        </summary>
        {/* The chart is drawn only when it is open, so that it measures its real width. */}
        {showChart && (
          <div className="motion-enter-fade pt-3">
            <PlanDetailChart
              planKey={planKey}
              simulation={simulation}
              yMax={yMax}
              start={start}
              end={end}
              events={events}
            />
          </div>
        )}
      </details>
    </section>
  )
}

function PlanDetailChart({
  planKey,
  simulation,
  yMax,
  start,
  end,
  events,
}: {
  planKey: PlanKey
  simulation: Simulation
  yMax: number
  start: string
  end: string
  events: ChartEvent[]
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const curve = simulation.curve
  const s = simulation.summary
  const plan = simulation.plan
  return (
    <GlucoseChart
      height={360}
      yMax={yMax}
      start={start}
      end={end}
      lines={[
        {
          id: `${planKey}-twin`,
          name: t('chart.twinCurve'),
          times: curve.times,
          values: curve.p50,
          colour: PLAN_COLOURS[planKey],
          style: 'solid',
          labelLowest: true,
          lowest: s.lowest_glucose_time
            ? { value: s.lowest_glucose_mg_dl, time: s.lowest_glucose_time }
            : undefined,
          band: { name: t('chart.band'), lower: curve.p10, upper: curve.p90 },
        },
        ...(curve.average_patient
          ? [
              {
                id: `${planKey}-average`,
                name: t('chart.averagePatient'),
                times: curve.times,
                values: curve.average_patient,
                colour: COLOURS.average,
                style: 'dotted' as const,
              },
            ]
          : []),
      ]}
      windows={[fastWindow(simulation, t)]}
      events={events}
      summary={t('results.chartSummary', {
        plan: plan.plan_name,
        value: formatNumber(s.lowest_glucose_mg_dl, language),
        time: s.lowest_glucose_time ? formatTime(s.lowest_glucose_time, language) : '-',
        percent: s.chance_of_low_during_fast.percent,
      })}
    />
  )
}

