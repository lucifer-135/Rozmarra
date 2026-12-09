import { useQuery } from '@tanstack/react-query'
import { Dna, Info, TriangleAlert } from 'lucide-react'
import { useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { fetchHistory, fetchIdfDar, fetchPatient, fetchTimeseries, fetchTwin } from '@/api/client'
import type { History, IdfDar, IdfDarItem, PatientDetail, Twin } from '@/api/types'
import { DailyBarChart } from '@/charts/DailyBarChart'
import { GlucoseChart } from '@/charts/GlucoseChart'
import { SignalChart } from '@/charts/SignalChart'
import { COLOURS } from '@/charts/theme'
import { IdfDarBadge } from '@/components/badges'
import { LearnMore } from '@/components/LearnMore'
import { QueryState } from '@/components/QueryState'
import { Facts, Section, StatTile } from '@/components/Section'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatDate, formatNumber, formatTime } from '@/lib/format'
import { useFastName, useMediaQuery, useMedicineName, usePatientName } from '@/lib/hooks'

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

function QuickSummarySection({
  patient,
  score,
}: {
  patient: PatientDetail
  score: IdfDar | undefined
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const medicineName = useMedicineName()
  const dose = useDose()
  const n = (v: number, digits = 0) => formatNumber(v, language, digits)

  const medicinesText =
    patient.medicines.length > 0
      ? patient.medicines
          .map((m) => {
            const scheduleText = m.schedule
              .map((s) =>
                t('virtual.medicines.doseAt', {
                  dose: dose(s.dose, s.unit),
                  time: formatTime(`2000-01-01T${s.time}`, language),
                }),
              )
              .join(t('common.listSeparator'))
            return scheduleText ? `${medicineName(m.name)} (${scheduleText})` : medicineName(m.name)
          })
          .join(t('common.listSeparator'))
      : t('virtual.quickSummary.noMedicines')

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
  const supportText = hasFrailtyNote
    ? `${supportStatus}; ${idfDarDetail(frailtyItem, t, language)}`
    : supportStatus

  const items: [string, string][] = [
    [t('virtual.quickSummary.medicines'), medicinesText],
    [t('virtual.record.egfr'), `${n(patient.egfr)} mL/min/1.73 m²`],
  ]
  if (hypoglycaemiaItem) {
    items.push([
      t('virtual.quickSummary.hypoglycaemia'),
      idfDarDetail(hypoglycaemiaItem, t, language),
    ])
  }
  items.push([t('virtual.quickSummary.homeSupport'), supportText])

  return (
    <Section title={t('virtual.quickSummary.title')}>
      <Facts items={items} />
    </Section>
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
      <Facts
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
          [
            t('virtual.record.yearsWithDiabetes'),
            t('virtual.record.years', { count: patient.years_with_diabetes }),
          ],
          [t('virtual.record.hba1c'), `${n(patient.hba1c_percent, 1)}%`],
          [t('virtual.record.fastingGlucose'), `${n(patient.fasting_glucose_mg_dl)} mg/dL`],
          [t('virtual.record.egfr'), `${n(patient.egfr)} mL/min/1.73 m²`],
          [t('virtual.record.creatinine'), `${n(patient.creatinine_mg_dl, 2)} mg/dL`],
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
            supportAtHome === true
              ? t('common.yes')
              : supportAtHome === false
                ? t('common.no')
                : t('common.notRecorded'),
          ],
        ]}
      />
    </Section>
  )
}

function MedicinesSection({ patient }: { patient: PatientDetail }) {
  const { t, i18n } = useTranslation()
  const medicineName = useMedicineName()
  const dose = useDose()
  return (
    <Section title={t('virtual.medicines.title')} description={t('virtual.medicines.description')}>
      <ul className="grid gap-3">
        {patient.medicines.map((m) => (
          <li key={m.name}>
            <p className="font-medium">{medicineName(m.name)}</p>
            <p className="text-muted-foreground">
              {m.schedule
                .map((s) =>
                  t('virtual.medicines.doseAt', {
                    dose: dose(s.dose, s.unit),
                    time: formatTime(`2000-01-01T${s.time}`, i18n.language),
                  }),
                )
                .join(t('common.listSeparator'))}
            </p>
          </li>
        ))}
      </ul>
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

function IdfDarSection({ score }: { score: IdfDar }) {
  const { t, i18n } = useTranslation()
  const isMdUp = useMediaQuery('(min-width: 768px)')
  const n = (v: number) => formatNumber(v, i18n.language, 1)
  return (
    <Section
      title={t('idfDar.title')}
      description={t('idfDar.description')}
      action={<IdfDarBadge category={score.category} total={score.total} />}
    >
      {isMdUp ? (
        <Table className="text-base">
          <TableHeader>
            <TableRow>
              <TableHead className="text-base whitespace-normal">{t('idfDar.item')}</TableHead>
              <TableHead className="text-base whitespace-normal">{t('idfDar.detail')}</TableHead>
              <TableHead className="text-right text-base whitespace-normal">
                {t('idfDar.points')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {score.items.map((item) => (
              <TableRow key={item.key}>
                <TableCell className="font-medium whitespace-normal">
                  {t(`idfDar.items.${item.key}`, { defaultValue: item.label })}
                </TableCell>
                <TableCell className="whitespace-normal text-muted-foreground">
                  {idfDarDetail(item, t, i18n.language)}
                </TableCell>
                <TableCell className="text-right whitespace-normal tabular-nums">
                  {item.points == null
                    ? '-'
                    : t('idfDar.pointsOf', { points: n(item.points), max: n(item.max_points) })}
                </TableCell>
              </TableRow>
            ))}
            <TableRow className="font-semibold">
              <TableCell colSpan={2} className="whitespace-normal">
                {t('idfDar.total')}
              </TableCell>
              <TableCell className="text-right tabular-nums">{n(score.total)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      ) : (
        <div className="grid gap-3">
          <ul className="grid gap-2.5">
            {score.items.map((item) => (
              <li key={item.key} className="rounded-xl border bg-parchment/40 p-3 text-base">
                <dl className="grid gap-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <dt className="font-medium">
                      {t(`idfDar.items.${item.key}`, { defaultValue: item.label })}
                    </dt>
                    <dd className="font-medium tabular-nums">
                      {item.points == null
                        ? '-'
                        : t('idfDar.pointsOf', { points: n(item.points), max: n(item.max_points) })}
                    </dd>
                  </div>
                  <dd className="text-muted-foreground">{idfDarDetail(item, t, i18n.language)}</dd>
                </dl>
              </li>
            ))}
          </ul>
          <div className="flex items-baseline justify-between gap-2 rounded-xl border bg-parchment px-3 py-2.5 text-base font-semibold">
            <span>{t('idfDar.total')}</span>
            <span className="tabular-nums">{n(score.total)}</span>
          </div>
        </div>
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
      {score.missing.length > 0 && (
        <p>{t('idfDar.missing', { range: `${n(score.range[0])} to ${n(score.range[1])}` })}</p>
      )}
    </Section>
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
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile
          label={t('virtual.history.meanGlucose')}
          value={`${n(s.mean_glucose_mg_dl)} mg/dL`}
        />
        <StatTile label={t('virtual.history.timeInRange')} value={`${n(s.time_in_range_percent)}%`} />
        <StatTile
          label={t('virtual.history.timeBelow70')}
          value={`${n(s.time_below_70_percent, 1)}%`}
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
        <p className="text-lg font-medium">
          {t('virtual.twin.fitSentence', { value: n(q.two_hour_forecast_rmse_mg_dl) })}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile
          label={t('virtual.twin.twoHourError')}
          value={`${n(q.two_hour_forecast_rmse_mg_dl)} mg/dL`}
        />
        <StatTile label={t('virtual.twin.heldOutError')} value={`${n(q.held_out_rmse_mg_dl)} mg/dL`} />
        <StatTile label={t('virtual.twin.heldOutMard')} value={`${n(q.held_out_mard_percent)}%`} />
      </div>
      <LearnMore>
        <p>{t('virtual.twin.reference')}</p>
      </LearnMore>
      <details className="rounded-[14px] bg-parchment p-4">
        <summary className="cursor-pointer font-medium">{t('virtual.twin.parameters')}</summary>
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
      </details>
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
  const { t, i18n } = useTranslation()
  const fastName = useFastName()
  const patientName = usePatientName()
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
        {(p) => (
          <>
            <p className="max-w-[70ch] text-lg text-muted-foreground">
              {t('virtual.intro', {
                name: patientName(p),
                fast: fastName(p.planned_fast.template_id),
                date: formatDate(p.planned_fast.date, i18n.language),
              })}
              {p.planned_fast.note && ` ${p.planned_fast.note}`}
            </p>
            <QuickSummarySection patient={p} score={score.data} />
            <div className="grid gap-6 lg:grid-cols-2">
              <RecordSection patient={p} score={score.data} />
              <div className="grid content-start gap-6">
                <MedicinesSection patient={p} />
                <GeneSection patient={p} />
              </div>
            </div>
          </>
        )}
      </QueryState>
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
      <div className="grid gap-6 lg:grid-cols-2">
        <QueryState query={score}>{(s) => <IdfDarSection score={s} />}</QueryState>
        <div className="grid content-start gap-6">
          <QueryState query={twin}>
            {(tw) => (
              <>
                <TwinSection twin={tw} hasRecordedGlucose={hasRecordedGlucose} />
                <SourcesSection
                  donor={tw.donor.patient_id ?? '-'}
                  isLocal={patient.data?.source === 'local'}
                />
              </>
            )}
          </QueryState>
        </div>
      </div>
    </div>
  )
}
