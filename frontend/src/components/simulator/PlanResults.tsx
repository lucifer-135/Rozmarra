import { Droplets, TriangleAlert } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Comparison, PlanOptions, Simulation } from '@/api/types'
import {
  type ChartEvent,
  type ChartWindow,
  GlucoseChart,
  type GlucoseLine,
} from '@/charts/GlucoseChart'
import { COLOURS } from '@/charts/theme'
import { ChanceBadge } from '@/components/badges'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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

/** The table that compares the two plans. It is also the text version of the two charts. */
export function ComparisonTable({ comparison }: { comparison: Comparison }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const isPhone = useMediaQuery('(max-width: 767px)', false)
  const plans: PlanKey[] = ['plan_a', 'plan_b']
  const simulationMultiDay = (s: Simulation) =>
    planSpansMultipleDays(s.plan.date, [
      s.markers.fast.start,
      s.markers.fast.end,
      ...s.markers.meals.map((m) => m.time),
      ...s.markers.medicines.map((m) => m.time),
      ...s.markers.activities.flatMap((a) => [a.start, a.end]),
    ])
  const multiDay = simulationMultiDay(comparison.plan_a) || simulationMultiDay(comparison.plan_b)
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
  const rows: [string, (s: Simulation) => ReactNode][] = [
    [t('results.chanceOfLow'), (s) => <ChanceBadge chance={s.summary.chance_of_low_during_fast} />],
    [t('results.lowest'), lowest],
    [
      t('results.minutesBelow70'),
      (s) => t('results.minutes', { count: s.summary.expected_minutes_below_70 }),
    ],
    [
      t('results.chanceOfHigh'),
      (s) =>
        s.summary.chance_of_high_after_fast ? (
          <ChanceBadge chance={s.summary.chance_of_high_after_fast} />
        ) : (
          t('results.noBreakingMeal')
        ),
    ],
  ]
  if (isPhone) {
    return (
      <div className="grid gap-3">
        <p className="text-base text-muted-foreground">{t('results.tableCaption')}</p>
        {rows.map(([label, cell]) => (
          <div key={label} className="grid gap-2 rounded-lg border bg-background p-3">
            <p className="font-medium text-muted-foreground">{label}</p>
            <div className="grid gap-2">
              {plans.map((key) => (
                <div key={key} className="grid gap-1">
                  <p className="flex items-center gap-2 font-medium">
                    <PlanKeyLine plan={key} />
                    {comparison[key].plan.plan_name}
                  </p>
                  <div>{cell(comparison[key])}</div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    )
  }
  return (
    <Table className="text-base">
      <TableCaption className="text-left text-base">{t('results.tableCaption')}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead className="text-base">
            <span className="sr-only">{t('results.measure')}</span>
          </TableHead>
          {plans.map((key) => (
            <TableHead key={key} className="text-base whitespace-normal">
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
          <TableRow key={label}>
            <TableHead scope="row" className="text-base font-normal whitespace-normal text-muted-foreground">
              {label}
            </TableHead>
            {plans.map((key) => (
              <TableCell key={key} className="whitespace-normal">
                {cell(comparison[key])}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}


export function DehydrationCaution({ comparison }: { comparison: Comparison }) {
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
    <Alert role="note" className="border-amber-400 bg-amber-50 text-amber-950">
      <Droplets aria-hidden />
      <AlertTitle className="text-base font-semibold">{t('results.cautionTitle')}</AlertTitle>
      <AlertDescription className="grid gap-1 text-base text-amber-950">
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
      </AlertDescription>
    </Alert>
  )
}

interface PlanChartEvent extends ChartEvent {
  caution?: string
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

export function FastingDoseCautions({
  comparison,
  options,
}: {
  comparison: Comparison
  options: PlanOptions | undefined
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const items: { key: string; text: string }[] = []
  for (const key of ['plan_a', 'plan_b'] as const) {
    const sim = comparison[key]
    for (const [idx, msg] of simulationFastingDoseCautions(sim, options, language, t).entries()) {
      items.push({
        key: `${key}-${idx}`,
        text: t('results.fastingDoseCautionPlan', { plan: sim.plan.plan_name, message: msg }),
      })
    }
  }
  if (items.length === 0) return null
  return (
    <Alert role="note" className="border-amber-400 bg-amber-50 text-amber-950">
      <TriangleAlert aria-hidden />
      <AlertTitle className="text-base font-semibold">
        {t('results.fastingDoseCautionTitle')}
      </AlertTitle>
      <AlertDescription className="grid gap-1 text-base text-amber-950">
        <ul className="list-disc pl-5">
          {items.map((item) => (
            <li key={item.key}>{item.text}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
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
        caution: flagged
          ? t('results.fastingDoseCaution', {
              medicine: name,
              time: formatEventTime(d.time, simulation.plan.date, multiDay, language, t, 'sentence'),
            })
          : undefined,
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

/** The meals, medicines and activities of a plan as text, in time order, below its chart. */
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
  const kinds = (['meal', 'medicine', 'activity'] as const).filter((k) =>
    events.some((e) => e.kind === k),
  )
  const sorted = [...events].sort((a, b) => toDate(a.start).getTime() - toDate(b.start).getTime())
  return (
    <dl className="grid gap-x-4 gap-y-1 text-base sm:grid-cols-[8rem_1fr]">
      {kinds.map((kind) => (
        <div key={kind} className="contents">
          <dt className="font-medium">{t(`chart.strip.${kind}`)}</dt>
          <dd>
            <ul className="grid gap-0.5">
              {sorted
                .filter((e) => e.kind === kind)
                .map((e, i) => (
                  <li key={i}>
                    <span className="tabular-nums text-muted-foreground">
                      {e.end
                        ? formatEventRange(e.start, e.end, planDate, multiDay, i18n.language, t)
                        : formatEventTime(e.start, planDate, multiDay, i18n.language, t)}
                    </span>{' '}
                    {e.label}
                    {e.caution && (
                      <span className="mt-1 block rounded-md border border-amber-400 bg-amber-50 px-2.5 py-1 text-amber-950">
                        {e.caution}
                      </span>
                    )}
                  </li>
                ))}
            </ul>
          </dd>
        </div>
      ))}
    </dl>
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
  const plans: PlanKey[] = ['plan_a', 'plan_b']
  const planLabel = (key: PlanKey) => t(`simulator.tab.${key}`)

  const lines: GlucoseLine[] = plans.map((key) => {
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
  const [eventsA, eventsB] = plans.map((key) => chartEvents(comparison[key], language, t))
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
    <section className="grid gap-2 rounded-xl border bg-card p-4">
      <h3 className="text-lg font-semibold">{t('results.combinedTitle')}</h3>
      <p className="text-base text-muted-foreground">{t('results.combinedDescription')}</p>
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
 * One plan: its name, the approval, and its meals, medicines and activities as text. Its own
 * chart, with the average patient, opens on request, because the combined chart above already
 * compares the two plans.
 */
export function PlanChart({
  planKey,
  simulation,
  yMax,
  start,
  end,
  options,
  action,
}: {
  planKey: PlanKey
  simulation: Simulation
  yMax: number
  start: string
  end: string
  options?: PlanOptions
  action?: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const plan = simulation.plan
  const events = chartEvents(simulation, i18n.language, t, options)
  const multiDay = planSpansMultipleDays(plan.date, [
    simulation.markers.fast.start,
    simulation.markers.fast.end,
    ...events.flatMap((e) => (e.end ? [e.start, e.end] : [e.start])),
  ])
  const [showChart, setShowChart] = useState(false)
  return (
    <section className="grid gap-2 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-lg font-semibold">
          <PlanKeyLine plan={planKey} />
          {plan.plan_name}
        </h3>
        {action}
      </div>
      <EventList events={events} planDate={plan.date} multiDay={multiDay} />
      <details
        className="rounded-lg border bg-background"
        onToggle={(e) => setShowChart(e.currentTarget.open)}
      >
        <summary className="cursor-pointer px-3 py-2 text-base font-medium text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          {t('results.showDetail')}
        </summary>
        {/* The chart is drawn only when it is open, so that it measures its real width. */}
        {showChart && (
          <div className="motion-enter-fade px-2 pb-2">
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

