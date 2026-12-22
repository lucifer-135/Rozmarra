import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Dna, Info, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { fetchHistory, fetchIdfDar, fetchPatient, fetchTimeseries, fetchTwin } from '@/api/client'
import type { History, IdfDar, IdfDarItem, PatientDetail, Twin } from '@/api/types'
import { DailyBarChart } from '@/charts/DailyBarChart'
import { GlucoseChart } from '@/charts/GlucoseChart'
import { SignalChart } from '@/charts/SignalChart'
import { COLOURS } from '@/charts/theme'
import { IdfDarBadge } from '@/components/badges'
import { buttonVariants } from '@/components/ui/button'
import { Disclosure, LearnMore } from '@/components/LearnMore'
import { QueryState } from '@/components/QueryState'
import { Section, StatTile } from '@/components/Section'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatDate, formatNumber, formatTime } from '@/lib/format'
import { useMediaQuery, useMedicineName, usePatientName } from '@/lib/hooks'
import { cn } from '@/lib/utils'

type PatientWithHomeSupport = PatientDetail & { support_at_home?: boolean | null }

function resolveHomeSupport(patient: PatientDetail, frailtyItem?: IdfDarItem): boolean | null {
  const raw = (patient as PatientWithHomeSupport).support_at_home
  if (typeof raw === 'boolean') return raw
  if (frailtyItem?.code === 'frailty.over_70_without_support') return false
  return null
}

function useDose() {
  const { t, i18n } = useTranslation()
  return (dose: number, unit: string) =>
    `${formatNumber(dose, i18n.language, 1)} ${t(`units.${unit}`, { defaultValue: unit })}`
}

function idfDarDetail(
  item: IdfDarItem,
  t: (key: string, options?: Record<string, unknown>) => string,
  language: string,
): string {
  if (!item.code) return item.detail
  const formatted: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(item.params ?? {})) {
    formatted[key] = typeof value === 'number' ? formatNumber(value, language, 1) : value
  }
  return t(`idfDar.details.${item.code}`, { ...formatted, defaultValue: item.detail })
}

function formatBloodPressure(raw: string, language: string, unit: string): string {
  const match = /^(\d+)\s*\/\s*(\d+)/.exec(raw.trim())
  if (!match) return raw
  return `${formatNumber(Number(match[1]), language)}/${formatNumber(Number(match[2]), language)} ${unit}`
}

/** The usual medicines as a day in time order, so that doses taken together appear together. */
function MedicineDay({ patient }: { patient: PatientDetail }) {
  const { t, i18n } = useTranslation()
  const medicineName = useMedicineName()
  const dose = useDose()
  const byTime = new Map<string, string[]>()
  for (const medicine of patient.medicines) {
    for (const slot of medicine.schedule) {
      const text = `${medicineName(medicine.name)} ${dose(slot.dose, slot.unit)}`
      byTime.set(slot.time, [...(byTime.get(slot.time) ?? []), text])
    }
  }
  if (byTime.size === 0) return <p>{t('virtual.quickSummary.noMedicines')}</p>
  return (
    <ol className="grid">
      {[...byTime].sort(([first], [second]) => first.localeCompare(second)).map(([time, doses]) => (
        <li
          key={time}
          className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 border-t py-2.5 first:border-t-0 first:pt-0"
        >
          <span className="tabular-nums text-muted-foreground">
            {formatTime(`2000-01-01T${time}`, i18n.language)}
          </span>
          <span className="grid gap-1 font-medium">
            {doses.map((text) => (
              <span key={text}>{text}</span>
            ))}
          </span>
        </li>
      ))}
    </ol>
  )
}

function KeyFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-lg leading-snug font-semibold">{children}</dd>
    </div>
  )
}

function QuickSummarySection({
  patient,
  score,
}: {
  patient: PatientDetail
  score: IdfDar | undefined
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const patientName = usePatientName()
  const n = (v: number, digits = 0) => formatNumber(v, language, digits)

  const hypoglycaemiaItem = score?.items.find((item) => item.key === 'hypoglycaemia')
  const frailtyItem = score?.items.find((item) => item.key === 'frailty')
  const supportAtHome = resolveHomeSupport(patient, frailtyItem)
  const supportStatus =
    supportAtHome === true
      ? t('virtual.quickSummary.supportYes')
      : supportAtHome === false
        ? t('virtual.quickSummary.supportNo')
        : t('virtual.quickSummary.supportNotRecorded')
  const hasFrailtyNote =
    frailtyItem?.code === 'frailty.over_70_without_support' ||
    frailtyItem?.code === 'frailty.impaired_cognition_or_frailty'

  return (
    <Section
      title={t('virtual.quickSummary.title')}
      action={
        <Link
          to={`/patients/${patient.patient_id}/simulator`}
          viewTransition
          className={cn(buttonVariants(), 'no-print text-base max-sm:w-full')}
        >
          <span>
            {t('patients.testPlan')}{' '}
            <span className="sr-only">
              {t('patients.forPatient', { name: patientName(patient) })}
            </span>
          </span>
          <ArrowRight aria-hidden />
        </Link>
      }
    >
      {patient.planned_fast.note && (
        <p className="text-muted-foreground">{patient.planned_fast.note}</p>
      )}
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
        <dl className="grid content-start gap-x-6 gap-y-5 sm:grid-cols-2">
          <KeyFact label={t('virtual.record.hba1c')}>{n(patient.hba1c_percent, 1)}%</KeyFact>
          <KeyFact label={t('virtual.record.egfr')}>{n(patient.egfr)} mL/min/1.73 m²</KeyFact>
          {hypoglycaemiaItem && (
            <KeyFact label={t('virtual.quickSummary.hypoglycaemia')}>
              {idfDarDetail(hypoglycaemiaItem, t, language)}
            </KeyFact>
          )}
          <KeyFact label={t('virtual.quickSummary.homeSupport')}>
            {supportStatus}
            {hasFrailtyNote && (
              <span className="block text-base font-medium">
                {idfDarDetail(frailtyItem, t, language)}
              </span>
            )}
          </KeyFact>
        </dl>
        <div className="grid content-start gap-3 max-lg:border-t max-lg:pt-5 lg:border-l lg:pl-10">
          <div>
            <h3 className="font-semibold">{t('virtual.quickSummary.medicines')}</h3>
            <p className="text-muted-foreground">{t('virtual.quickSummary.medicinesNote')}</p>
          </div>
          <MedicineDay patient={patient} />
        </div>
      </div>
    </Section>
  )
}

function RecordGroup({ title, items }: { title: string; items: [string, ReactNode][] }) {
  return (
    <div className="grid content-start gap-3">
      <h3 className="text-lg font-semibold">{title}</h3>
      <dl className="grid">
        {items.map(([label, value]) => (
          <div
            key={label}
            className="grid grid-cols-2 gap-x-4 border-t py-2 first:border-t-0 first:pt-0"
          >
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function RecordSection({ patient, score }: { patient: PatientDetail; score?: IdfDar }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const n = (v: number, digits = 0) => formatNumber(v, language, digits)
  const yesNo = (v: boolean) => (v ? t('common.yes') : t('common.no'))
  const frailtyItem = score?.items.find((item) => item.key === 'frailty')
  const supportAtHome = resolveHomeSupport(patient, frailtyItem)
  const fastWord = patient.fast_word
    ? t(`enums.fast_word.${patient.fast_word}`, { defaultValue: patient.fast_word })
    : t('common.notRecorded')
  return (
    <Section
      title={t('virtual.record.title')}
      description={
        patient.source === 'local'
          ? t('virtual.record.localDescription')
          : t('virtual.record.description')
      }
    >
      <div className="grid gap-x-10 gap-y-7 lg:grid-cols-2">
        <RecordGroup
          title={t('virtual.record.groups.person')}
          items={[
            [t('virtual.record.sex'), t(`virtual.record.sexValue.${patient.sex}`)],
            [t('virtual.record.city'), patient.city],
            [
              t('virtual.record.occupation'),
              patient.occupation && patient.occupation !== 'Not recorded'
                ? patient.occupation
                : t('common.notRecorded'),
            ],
            [
              t('virtual.record.fastWord'),
              <span key="fast-word" lang={language === 'hi' ? 'hi' : 'en'}>
                {fastWord}
              </span>,
            ],
          ]}
        />
        <RecordGroup
          title={t('virtual.record.groups.diabetes')}
          items={[
            [
              t('virtual.record.yearsWithDiabetes'),
              t('virtual.record.years', { count: patient.years_with_diabetes }),
            ],
            [t('virtual.record.hba1c'), `${n(patient.hba1c_percent, 1)}%`],
            [t('virtual.record.fastingGlucose'), `${n(patient.fasting_glucose_mg_dl)} mg/dL`],
            [t('virtual.record.egfr'), `${n(patient.egfr)} mL/min/1.73 m²`],
            [t('virtual.record.creatinine'), `${n(patient.creatinine_mg_dl, 2)} mg/dL`],
          ]}
        />
        <RecordGroup
          title={t('virtual.record.groups.body')}
          items={[
            [
              t('virtual.record.body'),
              t('virtual.record.bodyValue', {
                weight: n(patient.weight_kg),
                height: n(patient.height_cm),
                bmi: n(patient.bmi, 1),
              }),
            ],
            [
              t('virtual.record.bloodPressure'),
              formatBloodPressure(patient.blood_pressure, language, t('units.mmHg')),
            ],
            [
              t('virtual.record.restingHeartRate'),
              t('virtual.record.beatsPerMinute', { value: n(patient.resting_heart_rate) }),
            ],
          ]}
        />
        <RecordGroup
          title={t('virtual.record.groups.conditions')}
          items={[
            [t('virtual.record.hypertension'), yesNo(patient.conditions.hypertension)],
            [t('virtual.record.kidneyDisease'), yesNo(patient.conditions.chronic_kidney_disease)],
            [
              t('virtual.record.heartDisease'),
              t(`virtual.record.heartDiseaseValue.${patient.conditions.heart_disease}`, {
                defaultValue: patient.conditions.heart_disease,
              }),
            ],
            [
              t('virtual.record.supportAtHome'),
              supportAtHome === null ? t('common.notRecorded') : yesNo(supportAtHome),
            ],
          ]}
        />
      </div>
    </Section>
  )
}

function GeneSection({ patient }: { patient: PatientDetail }) {
  const { t, i18n } = useTranslation()
  const usual = patient.cyp2c9.genotype === '*1/*1'
  return (
    <Section title={t('virtual.gene.title')} description={t('virtual.gene.description')}>
      <div className="flex items-start gap-3">
        <Dna aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="grid gap-2">
          <p>
            {t('virtual.gene.genotype')}{' '}
            <span className="font-semibold">CYP2C9 {patient.cyp2c9.genotype}</span>
          </p>
          <p>{usual ? t('virtual.gene.usual') : t('virtual.gene.reduced')}</p>
          {!usual && (
            <p className="text-muted-foreground">
              {t('virtual.gene.clearance', {
                percent: formatNumber(patient.cyp2c9.clearance_factor * 100, i18n.language),
              })}
            </p>
          )}
        </div>
      </div>
    </Section>
  )
}

// The bands of the IDF-DAR score: up to 3 points, up to 6 points, and more than 6 points. The
// scale ends at 12 points, so that the three bands stay readable. A higher total sits at the end.
const SCALE_END = 12
const SCALE_BANDS = [
  { category: 'low', width: 3, className: 'bg-slate-200' },
  { category: 'moderate', width: 3, className: 'bg-amber-200' },
  { category: 'high', width: 6, className: 'bg-amber-400' },
] as const

function RiskScale({ total }: { total: number }) {
  const { t } = useTranslation()
  const position = (Math.min(total, SCALE_END) / SCALE_END) * 100
  return (
    <div aria-hidden className="grid gap-1.5 pt-2">
      <div className="relative">
        <div className="flex gap-0.5">
          {SCALE_BANDS.map((band) => (
            <span
              key={band.category}
              className={cn('h-3 first:rounded-l-full last:rounded-r-full', band.className)}
              style={{ flexGrow: band.width, flexBasis: 0 }}
            />
          ))}
        </div>
        <span
          className="absolute top-1/2 h-6 w-2 -translate-1/2 rounded-full bg-foreground ring-2 ring-card"
          style={{ left: `clamp(0.25rem, ${position}%, calc(100% - 0.25rem))` }}
        />
      </div>
      <div className="flex gap-2 text-muted-foreground sm:gap-0.5">
        {SCALE_BANDS.map((band) => (
          <span key={band.category} className="min-w-0" style={{ flexGrow: band.width, flexBasis: 0 }}>
            {t(`idfDar.category.${band.category}`)}
          </span>
        ))}
      </div>
    </div>
  )
}

function IdfDarItemRow({ item }: { item: IdfDarItem }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => formatNumber(v, i18n.language, 1)
  const share = item.points && item.max_points ? (item.points / item.max_points) * 100 : 0
  return (
    <li className="grid content-start gap-1.5 border-t py-3">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium">
            {t(`idfDar.items.${item.key}`, { defaultValue: item.label })}
          </p>
          <p className="text-muted-foreground">{idfDarDetail(item, t, i18n.language)}</p>
        </div>
        <p className="shrink-0 font-medium tabular-nums">
          {item.points == null
            ? '-'
            : t('idfDar.pointsOf', { points: n(item.points), max: n(item.max_points) })}
        </p>
      </div>
      {share > 0 && (
        <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-secondary">
          <span className="block h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
        </span>
      )}
    </li>
  )
}

function IdfDarSection({ score }: { score: IdfDar }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => formatNumber(v, i18n.language, 1)
  // An item without an answer has no points yet, so it stays visible with the items that count.
  const zeroItems = score.items.filter((item) => item.points === 0)
  const scoringItems = score.items
    .filter((item) => item.points !== 0)
    .sort((first, second) => (second.points ?? 0) - (first.points ?? 0))
  return (
    <Section
      title={t('idfDar.title')}
      description={t('idfDar.description')}
      action={<IdfDarBadge category={score.category} total={score.total} />}
    >
      <div className="grid gap-1">
        <p className="flex items-baseline justify-between gap-2 text-lg font-semibold">
          <span>{t('idfDar.total')}</span>
          <span className="text-2xl tabular-nums">{n(score.total)}</span>
        </p>
        <RiskScale total={score.total} />
      </div>
      {score.missing.length > 0 && (
        <p>
          {t('idfDar.missing', {
            range: t('results.fromTo', { from: n(score.range[0]), to: n(score.range[1]) }),
          })}
        </p>
      )}
      {scoringItems.length > 0 && (
        <div>
          <h3 className="mb-2 text-lg font-semibold">{t('idfDar.scoringItems')}</h3>
          <ul className="grid gap-x-10 lg:grid-cols-2">
            {scoringItems.map((item) => (
              <IdfDarItemRow key={item.key} item={item} />
            ))}
          </ul>
        </div>
      )}
      {zeroItems.length > 0 && (
        <Disclosure label={t('idfDar.zeroItems', { count: zeroItems.length })}>
          <ul className="grid gap-x-10 lg:grid-cols-2">
            {zeroItems.map((item) => (
              <IdfDarItemRow key={item.key} item={item} />
            ))}
          </ul>
        </Disclosure>
      )}
      <LearnMore>
        <p>{t('idfDar.bands')}</p>
        {score.note && (
          <p className="flex items-start gap-2">
            <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
            {t('idfDar.otherFasts')}
          </p>
        )}
      </LearnMore>
    </Section>
  )
}

/** How the measured time was divided between low, target and high glucose, as one bar. */
function TimeInRangeBar({ summary }: { summary: History['summary'] }) {
  const { t, i18n } = useTranslation()
  const below = summary.time_below_70_percent
  const inRange = summary.time_in_range_percent
  if (below == null || inRange == null) return null
  const parts = [
    { key: 'timeBelow70', value: below, digits: 1, className: 'bg-[#a14a00]' },
    { key: 'timeInRange', value: inRange, digits: 0, className: 'bg-[#2e8b57]' },
    {
      key: 'timeAbove180',
      value: Math.max(0, 100 - inRange - below),
      digits: 0,
      className: 'bg-[#c79a2b]',
    },
  ]
  return (
    <div className="grid gap-3">
      <h3 className="text-lg font-semibold">{t('virtual.history.rangeTitle')}</h3>
      <div aria-hidden className="flex h-4 gap-0.5 overflow-hidden rounded-full">
        {parts
          .filter((part) => part.value > 0)
          .map((part) => (
            <span key={part.key} className={part.className} style={{ width: `${part.value}%` }} />
          ))}
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        {parts.map((part) => (
          <div key={part.key} className="flex items-center gap-2">
            <span aria-hidden className={cn('size-3 shrink-0 rounded-full', part.className)} />
            <dt className="text-muted-foreground">{t(`virtual.history.${part.key}`)}</dt>
            <dd className="font-semibold tabular-nums">
              {formatNumber(part.value, i18n.language, part.digits)}%
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function HistorySection({ patientId, history }: { patientId: string; history: History }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const n = (v: number | null, digits = 0) => (v == null ? '-' : formatNumber(v, language, digits))
  const series = useQuery({
    queryKey: ['timeseries', patientId, history.start, history.end],
    queryFn: () => fetchTimeseries(patientId, history.start, history.end),
  })
  const s = history.summary
  const range =
    history.days.length > 0
      ? {
          from: formatDate(history.days[0].date, language),
          to: formatDate(history.days[history.days.length - 1].date, language),
        }
      : {
          from: formatDate(history.start, language),
          to: formatDate(history.end, language),
        }
  return (
    <Section
      title={t('virtual.history.title', { days: s.days })}
      description={t('virtual.history.description', range)}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile
          label={t('virtual.history.meanGlucose')}
          value={`${n(s.mean_glucose_mg_dl)} mg/dL`}
        />
        <StatTile
          label={t('virtual.history.meanSteps')}
          value={t('virtual.history.stepsValue', { value: n(s.mean_daily_steps) })}
        />
        <StatTile
          label={t('virtual.history.meanSleep')}
          value={t('virtual.history.hoursValue', { value: n(s.mean_sleep_hours, 1) })}
        />
      </div>
      <TimeInRangeBar summary={s} />
      <QueryState query={series} loadingText={t('virtual.history.loadingSignals')}>
        {(data) => {
          const glucose = data.signals.glucose_cgm
          const heart = data.signals.heart_rate
          return (
            <div className="grid gap-6">
              <div>
                <h3 className="mb-2 text-lg font-semibold">{t('virtual.history.glucoseTitle')}</h3>
                <GlucoseChart
                  multiDay
                  height={300}
                  start={history.start}
                  end={history.end}
                  lines={[
                    {
                      id: 'cgm',
                      name: t('chart.measuredGlucose'),
                      times: glucose?.times ?? [],
                      values: glucose?.values ?? [],
                      colour: COLOURS.measured,
                      style: 'solid',
                    },
                  ]}
                  summary={t('virtual.history.glucoseSummary', {
                    mean: n(s.mean_glucose_mg_dl),
                    inRange: n(s.time_in_range_percent),
                    below: n(s.time_below_70_percent, 1),
                    ...range,
                  })}
                />
              </div>
              <div className="grid gap-6 lg:grid-cols-3">
                <div>
                  <h3 className="mb-2 text-lg font-semibold">{t('virtual.history.heartTitle')}</h3>
                  <SignalChart
                    multiDay
                    start={history.start}
                    end={history.end}
                    times={heart?.times ?? []}
                    values={heart?.values ?? []}
                    unit={t('virtual.history.bpm')}
                    summary={t('virtual.history.heartSummary', range)}
                  />
                </div>
                <div>
                  <h3 className="mb-2 text-lg font-semibold">{t('virtual.history.stepsTitle')}</h3>
                  <DailyBarChart
                    dates={history.days.map((d) => d.date)}
                    values={history.days.map((d) => d.steps)}
                    unit={t('virtual.history.stepsUnit')}
                    summary={t('virtual.history.stepsSummary', {
                      value: n(s.mean_daily_steps),
                    })}
                  />
                </div>
                <div>
                  <h3 className="mb-2 text-lg font-semibold">{t('virtual.history.sleepTitle')}</h3>
                  <DailyBarChart
                    dates={history.days.map((d) => d.date)}
                    values={history.days.map((d) => d.sleep_hours)}
                    unit={t('virtual.history.hoursUnit')}
                    digits={1}
                    summary={t('virtual.history.sleepSummary', {
                      value: n(s.mean_sleep_hours, 1),
                    })}
                  />
                </div>
              </div>
            </div>
          )
        }}
      </QueryState>
    </Section>
  )
}

function scientific(value: number, language: string): string {
  if (value === 0 || (Math.abs(value) >= 0.01 && Math.abs(value) < 10_000)) {
    return formatNumber(value, language, 4)
  }
  const exponent = Math.floor(Math.log10(Math.abs(value)))
  const mantissa = value / 10 ** exponent
  const superscript = String(exponent).replace(/[-0-9]/g, (c) => '⁻⁰¹²³⁴⁵⁶⁷⁸⁹'['-0123456789'.indexOf(c)])
  return `${formatNumber(mantissa, language, 2)} × 10${superscript}`
}

function TwinSection({ twin, hasRecordedGlucose }: { twin: Twin; hasRecordedGlucose: boolean }) {
  const { t, i18n } = useTranslation()
  const isMdUp = useMediaQuery('(min-width: 768px)')
  const q = twin.fit_quality
  const n = (v: number | null, digits = 1) =>
    v == null ? '-' : formatNumber(v, i18n.language, digits)
  return (
    <Section title={t('virtual.twin.title')} description={t('virtual.twin.description')}>
      <p>
        {t('virtual.twin.donor', {
          donor: twin.donor.patient_id ?? '-',
          dataset: twin.donor.dataset ?? '-',
        })}
      </p>
      {!hasRecordedGlucose && (
        <p
          role="note"
          className="flex items-start gap-2 rounded-lg border border-amber-400 bg-amber-50 p-3 text-base text-amber-950"
        >
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>
            {t('virtual.twin.donorErrorsNote', { donor: twin.donor.patient_id ?? '-' })}
          </span>
        </p>
      )}
      {q.two_hour_forecast_rmse_mg_dl != null && (
        <p className="font-medium">
          {t('virtual.twin.fitSentence', { value: n(q.two_hour_forecast_rmse_mg_dl) })}
        </p>
      )}
      <p className="text-muted-foreground">{t('virtual.twin.reference')}</p>
      <Disclosure label={t('virtual.twin.moreErrors')}>
        <div className="grid gap-3 sm:grid-cols-3">
          <StatTile
            label={t('virtual.twin.twoHourError')}
            value={`${n(q.two_hour_forecast_rmse_mg_dl)} mg/dL`}
          />
          <StatTile
            label={t('virtual.twin.heldOutError')}
            value={`${n(q.held_out_rmse_mg_dl)} mg/dL`}
          />
          <StatTile label={t('virtual.twin.heldOutMard')} value={`${n(q.held_out_mard_percent)}%`} />
        </div>
        {isMdUp ? (
          <Table className="mt-3 text-base">
            <TableHeader>
              <TableRow>
                <TableHead className="text-base whitespace-normal">
                  {t('virtual.twin.parameter')}
                </TableHead>
                <TableHead className="text-right text-base whitespace-normal">
                  {t('virtual.twin.value')}
                </TableHead>
                <TableHead className="text-right text-base whitespace-normal">
                  {t('virtual.twin.spread')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {twin.parameters.map((p) => (
                <TableRow key={p.name}>
                  <TableCell className="whitespace-normal">
                    {t(`virtual.twin.parameterNames.${p.name}`, { defaultValue: p.label })}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {scientific(p.value, i18n.language)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatNumber(p.log_sd, i18n.language, 2)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <ul className="mt-3 grid gap-2.5">
            {twin.parameters.map((p) => (
              <li key={p.name} className="rounded-xl border bg-background p-3 text-base">
                <dl className="grid gap-1">
                  <div className="font-medium">
                    {t(`virtual.twin.parameterNames.${p.name}`, { defaultValue: p.label })}
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">{t('virtual.twin.value')}</dt>
                    <dd className="tabular-nums">{scientific(p.value, i18n.language)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">{t('virtual.twin.spread')}</dt>
                    <dd className="tabular-nums">{formatNumber(p.log_sd, i18n.language, 2)}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-muted-foreground">{t('virtual.twin.spreadNote')}</p>
      </Disclosure>
    </Section>
  )
}

function SourcesSection({ donor, isLocal }: { donor: string; isLocal: boolean }) {
  const { t } = useTranslation()
  return (
    <Section title={t('virtual.sources.title')}>
      <p>{isLocal ? t('virtual.sources.localRecord') : t('virtual.sources.record')}</p>
      <LearnMore>
        <ul className="list-disc space-y-1 pl-6">
          <li>{t('virtual.sources.twin', { donor })}</li>
          <li>{isLocal ? t('virtual.sources.noHistory') : t('virtual.sources.history')}</li>
        </ul>
      </LearnMore>
    </Section>
  )
}

/** Screen 2: what the twin knows about the patient. */
export function VirtualPatientPage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const patient = useQuery({ queryKey: ['patient', id], queryFn: () => fetchPatient(id) })
  const hasRecordedGlucose = patient.data
    ? (patient.data.has_recorded_glucose ?? patient.data.source === 'synthetic')
    : false
  const score = useQuery({ queryKey: ['idf-dar', id], queryFn: () => fetchIdfDar(id) })
  const twin = useQuery({ queryKey: ['twin', id], queryFn: () => fetchTwin(id) })
  const history = useQuery({
    queryKey: ['history', id],
    queryFn: () => fetchHistory(id),
    enabled: hasRecordedGlucose,
  })

  return (
    <div className="grid gap-6">
      <h2 className="sr-only">{t('screens.virtualPatient')}</h2>
      <QueryState query={patient}>
        {(p) => <QuickSummarySection patient={p} score={score.data} />}
      </QueryState>
      <QueryState query={score}>{(s) => <IdfDarSection score={s} />}</QueryState>
      {patient.data && !hasRecordedGlucose ? (
        <Section title={t('virtual.history.noRecordedTitle')}>
          <p>{t('virtual.history.noRecordedBody')}</p>
        </Section>
      ) : (
        hasRecordedGlucose && (
          <QueryState query={history}>
            {(h) => <HistorySection patientId={id} history={h} />}
          </QueryState>
        )
      )}
      {patient.data && <RecordSection patient={patient.data} score={score.data} />}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <QueryState query={twin}>
          {(tw) => <TwinSection twin={tw} hasRecordedGlucose={hasRecordedGlucose} />}
        </QueryState>
        <div className="grid content-start gap-6">
          {patient.data && <GeneSection patient={patient.data} />}
          {twin.data && (
            <SourcesSection
              donor={twin.data.donor.patient_id ?? '-'}
              isLocal={patient.data?.source === 'local'}
            />
          )}
        </div>
      </div>
    </div>
  )
}
