import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CircleDot,
  OctagonAlert,
  Pause,
  Play,
  SignalLow,
  SkipForward,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { fetchPatients, fetchReplay, fetchReplayAt, fetchTimeseries } from '@/api/client'
import type { Chance, ReplayMoment, ReplayOverview } from '@/api/types'
import { ChanceChart } from '@/charts/ChanceChart'
import { type GlucoseLine, GlucoseChart } from '@/charts/GlucoseChart'
import { SignalChart } from '@/charts/SignalChart'
import { COLOURS } from '@/charts/theme'
import { ChanceText } from '@/components/badges'
import { EmptyNotice } from '@/components/EmptyNotice'
import { LoadError, Loading, QueryState } from '@/components/QueryState'
import { Lede } from '@/components/LearnMore'
import { Section } from '@/components/Section'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { addMinutes, formatDate, formatNumber, formatTime, toDate } from '@/lib/format'
import { useDebouncedValue, useIsResearchMode, useMediaQuery } from '@/lib/hooks'
import { cn } from '@/lib/utils'

const STEP_MINUTES = 5
const HOURS_BEFORE = 6
const HOURS_AFTER = 2
const STEPS = [
  { minutes: -30, label: 'monitor.back30', Icon: ChevronsLeft },
  { minutes: -STEP_MINUTES, label: 'monitor.back5', Icon: ChevronLeft },
  { minutes: STEP_MINUTES, label: 'monitor.forward5', Icon: ChevronRight },
  { minutes: 30, label: 'monitor.forward30', Icon: ChevronsRight },
] as const

function useMomentText() {
  const { t, i18n } = useTranslation()
  return (time: string) =>
    t('monitor.timeOn', {
      time: formatTime(time, i18n.language),
      date: formatDate(time, i18n.language),
    })
}

/**
 * The alert panel: what the doctor would see at this moment of the fast. The title states that
 * the chance passed the alert level, and not that low glucose is likely, because the alert level
 * is a small chance chosen to detect most events early.
 */
function AlertPanel({
  moment,
  firstAlert,
  threshold,
}: {
  moment: ReplayMoment
  firstAlert?: string
  threshold: number
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  if (!moment.enough_data) {
    return (
      <div className="flex items-start gap-3 rounded-2xl bg-slate-50 p-4 ring-2 ring-slate-400">
        <SignalLow aria-hidden className="mt-0.5 size-6 shrink-0" />
        <div className="grid gap-1 text-base">
          <p className="text-lg leading-snug font-semibold">{t('monitor.noPredictionTitle')}</p>
          <p>{t('monitor.notEnoughData')}</p>
        </div>
      </div>
    )
  }
  const chance = moment.chance_of_low_next_60_min as Chance
  const lowest =
    moment.predicted_lowest_mg_dl == null
      ? t('monitor.lowestUnavailable')
      : moment.predicted_lowest_time
        ? t('monitor.lowest', {
            value: formatNumber(moment.predicted_lowest_mg_dl, language),
            time: formatTime(moment.predicted_lowest_time, language),
          })
        : t('monitor.lowestNoTime', {
            value: formatNumber(moment.predicted_lowest_mg_dl, language),
          })
  const reasons = moment.reasons ?? []
  const style = moment.alert
    ? 'bg-red-50 text-red-950 ring-red-500'
    : moment.above_alert_threshold
      ? 'bg-amber-50 text-amber-950 ring-amber-500'
      : 'bg-card ring-border'
  const title = moment.alert
    ? t('monitor.alertTitle', { level: formatNumber(threshold * 100, language, 1) })
    : moment.above_alert_threshold
      ? t('monitor.stillAboveTitle')
      : t('monitor.noAlertTitle')
  const Icon = moment.alert ? OctagonAlert : moment.above_alert_threshold ? TriangleAlert : CircleDot
  return (
    // The colours change smoothly between the three states, without any movement, because the
    // state can change at every step of the slider.
    <div
      className={cn(
        'grid gap-4 rounded-2xl p-4 text-base ring-2 transition-[background-color,box-shadow,color] duration-200 sm:p-5',
        style,
      )}
    >
      <div className="flex items-start gap-3">
        <Icon aria-hidden className="mt-0.5 size-6 shrink-0" />
        <p className="text-lg leading-snug font-semibold">{title}</p>
      </div>
      {moment.above_alert_threshold && !moment.alert && firstAlert && (
        <p>{t('monitor.stillAboveDetail', { time: formatTime(firstAlert, language) })}</p>
      )}
      <div className="grid gap-1 border-t border-current/20 pt-3">
        <p>{t('monitor.estimatedChance')}</p>
        <ChanceText chance={chance} className="text-3xl [&>svg]:mt-2 [&>svg]:size-6" />
      </div>
      <p className="border-t border-current/20 pt-3">{lowest}</p>
      {reasons.length > 0 && (
        <div className="border-t border-current/20 pt-3">
          <p className="font-medium">{t('monitor.mainReasons')}</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {reasons.map((r) => (
              <li key={r.feature}>{language === 'hi' ? r.hi : r.en}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** The step of a link such as "?at=19:30" or "?at=2026-10-15T19:30", or the first step. */
function startIndex(times: string[], at: string | null) {
  if (!at) return 0
  return Math.max(0, times.findIndex((time) => time === at || time.slice(11, 16) === at))
}

function Monitor({ patientId, overview }: { patientId: string; overview: ReplayOverview }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const momentText = useMomentText()
  const sliderId = useId()
  // On a wide screen the list of alerts stays in view beside the charts.
  const isWide = useMediaQuery('(min-width: 1024px)', true)
  const [searchParams] = useSearchParams()
  const [index, setIndex] = useState(() => startIndex(overview.times, searchParams.get('at')))
  const [playing, setPlaying] = useState(false)
  const [showAfter, setShowAfter] = useState(false)
  const last = overview.times.length - 1
  const settled = useDebouncedValue(index, playing ? 0 : 200)
  const now = overview.times[settled]

  const moment = useQuery({
    queryKey: ['replay-at', patientId, now],
    queryFn: () => fetchReplayAt(patientId, now),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  })
  const start = addMinutes(now, -HOURS_BEFORE * 60)
  const end = addMinutes(now, HOURS_AFTER * 60)
  const recorded = useQuery({
    queryKey: ['timeseries', patientId, overview.fast_start, overview.fast_end, 'monitor'],
    queryFn: () =>
      fetchTimeseries(
        patientId,
        addMinutes(overview.fast_start, -HOURS_BEFORE * 60),
        addMinutes(overview.fast_end, HOURS_AFTER * 60),
      ),
    enabled: showAfter,
    staleTime: Infinity,
  })

  // While playing, the replay moves forward by one step after each answer arrives.
  useEffect(() => {
    if (!playing || moment.isFetching) return
    const timer = window.setTimeout(() => {
      if (index + 1 >= last) setPlaying(false)
      setIndex(Math.min(last, index + 1))
    }, 600)
    return () => window.clearTimeout(timer)
  }, [playing, index, last, moment.isFetching])

  const alertsSoFar = overview.alerts.filter((a) => toDate(a.time) <= toDate(now))
  const nextAlert = overview.alerts.find((a) => toDate(a.time) > toDate(overview.times[index]))
  const jump = (minutes: number) =>
    setIndex((i) => Math.max(0, Math.min(last, i + Math.round(minutes / STEP_MINUTES))))
  const goTo = (time: string) => setIndex(Math.max(0, overview.times.indexOf(time)))

  const data = moment.data
  const lines: GlucoseLine[] = []
  if (data) {
    lines.push({
      id: 'cgm',
      name: t('monitor.readingsSoFar'),
      times: data.glucose.times,
      values: data.glucose.values,
      colour: COLOURS.measured,
      style: 'solid',
    })
    if (data.forecast) {
      lines.push({
        id: 'forecast',
        name: t('monitor.forecast'),
        times: data.forecast.times,
        values: data.forecast.p50,
        // The forecast continues the readings, so it keeps their colour and differs by its dashes.
        colour: COLOURS.measured,
        style: 'dashed',
        band: { name: t('monitor.forecastBand'), lower: data.forecast.p10, upper: data.forecast.p90 },
      })
    }
  }
  const later = recorded.data?.signals.glucose_cgm
  if (showAfter && later) {
    const from = toDate(now).getTime()
    const keep = later.times.map((time) => toDate(time).getTime() > from)
    lines.push({
      id: 'after',
      name: t('monitor.readingsAfter'),
      times: later.times.filter((_, i) => keep[i]),
      values: later.values.filter((_, i) => keep[i]),
      colour: COLOURS.average,
      style: 'dotted',
    })
  }

  const alertLog = (
    <>
      <h3 className="text-lg font-semibold">{t('monitor.alertsSoFar')}</h3>
      {alertsSoFar.length === 0 ? (
        <p className="text-base text-muted-foreground">{t('monitor.noAlertsYet')}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {alertsSoFar.map((a) => (
            <li key={a.time} className="motion-enter-pop">
              <Button variant="outline" className="text-base" onClick={() => goTo(a.time)}>
                <OctagonAlert aria-hidden className="text-red-700" />
                {t('monitor.alertAt', {
                  time: formatTime(a.time, language),
                  percent: a.chance.percent,
                })}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  )

  const refreshing = cn(
    'transition-opacity duration-150',
    moment.isFetching && !playing && 'opacity-70 delay-200',
  )

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Lede text={t('monitor.intro')} className="max-w-[70ch]" />
        <p className="max-w-[80ch] text-base text-muted-foreground">
          {t('monitor.alertPerformance')}
        </p>
      </div>

      {moment.isError && <LoadError error={moment.error} onRetry={() => void moment.refetch()} />}
      {!data && moment.isPending && <Loading text={t('monitor.loading')} />}

      {/* The status comes first in the page, so that a phone or a projector shows the alert and its
          reasons before the controls. On a wide screen it stays beside the charts. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {data && (
          <aside
            aria-label={t('monitor.statusTitle')}
            className="grid gap-5 lg:sticky lg:top-[calc(var(--header-height)+6rem)] lg:order-2"
          >
            <div aria-live="polite" className={refreshing}>
              <AlertPanel
                moment={data}
                firstAlert={alertsSoFar.at(-1)?.time}
                threshold={overview.alert_threshold}
              />
            </div>
            {isWide && <div className="grid gap-2">{alertLog}</div>}
          </aside>
        )}

        <div className="grid gap-6">
          <section
            className="grid gap-4 rounded-2xl bg-card p-4 ring-1 ring-border sm:p-5"
            aria-label={t('monitor.controls')}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <label htmlFor={sliderId} className="text-base font-medium text-muted-foreground">
                {t('monitor.sliderLabel')}
              </label>
              <p className="text-xl font-semibold tabular-nums" aria-live="polite">
                {momentText(overview.times[index])}
              </p>
            </div>
            <div className="grid">
              {/* Each mark is an alert that the replay has already reached. */}
              <div aria-hidden className="relative mx-2 h-4">
                {alertsSoFar.map((a) => (
                  <span
                    key={a.time}
                    className="absolute bottom-0 -translate-x-1/2 border-x-[6px] border-t-[10px] border-x-transparent border-t-red-700"
                    style={{ left: `${(overview.times.indexOf(a.time) / Math.max(1, last)) * 100}%` }}
                  />
                ))}
              </div>
              <input
                id={sliderId}
                type="range"
                min={0}
                max={last}
                step={1}
                value={index}
                aria-valuetext={momentText(overview.times[index])}
                onChange={(e) => {
                  setPlaying(false)
                  setIndex(Number(e.target.value))
                }}
                className="h-8 w-full cursor-pointer rounded-md accent-[var(--primary)] outline-none focus-visible:ring-3 focus-visible:ring-ring"
              />
              <div className="flex flex-wrap justify-between gap-x-4 text-base text-muted-foreground">
                <span>{t('monitor.fastStart', { time: momentText(overview.fast_start) })}</span>
                <span>{t('monitor.fastEnd', { time: momentText(overview.fast_end) })}</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              <Button
                className="col-span-2 text-base"
                onClick={() => setPlaying((p) => !p)}
                aria-pressed={playing}
              >
                {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
                {playing ? t('monitor.pause') : t('monitor.play')}
              </Button>
              <Button
                variant="outline"
                className="col-span-2 text-base"
                disabled={!nextAlert}
                onClick={() => nextAlert && goTo(nextAlert.time)}
              >
                <SkipForward aria-hidden />
                {t('monitor.nextAlert')}
              </Button>
              {STEPS.map(({ minutes, label, Icon }) => (
                <Button
                  key={label}
                  variant="outline"
                  className="h-auto min-h-10 px-2.5 text-base whitespace-normal max-md:min-h-11"
                  onClick={() => jump(minutes)}
                >
                  {minutes < 0 && <Icon aria-hidden />}
                  {t(label)}
                  {minutes > 0 && <Icon aria-hidden />}
                </Button>
              ))}
            </div>
          </section>

          {data && (
            <div className={cn('grid gap-6', refreshing)}>
              <Section
                title={t('monitor.glucoseTitle')}
                description={t('monitor.glucoseDescription')}
              >
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={`${sliderId}-after`}
                    checked={showAfter}
                    onCheckedChange={(checked) => setShowAfter(checked === true)}
                  />
                  <Label htmlFor={`${sliderId}-after`} className="text-base font-normal">
                    {t('monitor.showAfter')}
                  </Label>
                </div>
                <GlucoseChart
                  height={340}
                  start={start}
                  end={end}
                  lines={lines}
                  windows={[
                    {
                      start: overview.fast_start,
                      end: overview.fast_end,
                      label: t('monitor.fastWindow'),
                    },
                  ]}
                  moments={[{ time: now, label: t('monitor.now') }]}
                  summary={
                    data.enough_data
                      ? data.predicted_lowest_mg_dl != null
                        ? t('monitor.glucoseSummary', {
                            time: formatTime(now, language),
                            percent: data.chance_of_low_next_60_min?.percent ?? 0,
                            value: formatNumber(data.predicted_lowest_mg_dl, language),
                          })
                        : t('monitor.glucoseSummaryNoLowest', {
                            time: formatTime(now, language),
                            percent: data.chance_of_low_next_60_min?.percent ?? 0,
                          })
                      : t('monitor.notEnoughData')
                  }
                />
              </Section>

              <Section title={t('monitor.timelineTitle')} description={t('monitor.timelineDescription')}>
                <ChanceChart
                  times={overview.times}
                  chances={overview.chances.map((c, i) =>
                    i <= settled && overview.enough_data[i] ? c : null,
                  )}
                  threshold={overview.alert_threshold}
                  alerts={alertsSoFar.map((a) => a.time)}
                  now={now}
                  start={overview.fast_start}
                  end={overview.fast_end}
                  summary={t('monitor.timelineSummary', { count: alertsSoFar.length })}
                />
                {!isWide && <div className="grid gap-2">{alertLog}</div>}
              </Section>
            </div>
          )}
        </div>
      </div>

      {data && (
        <div className={refreshing}>
          <Section title={t('monitor.signalsTitle')} description={t('monitor.signalsDescription')}>
            <div className="grid gap-6 lg:grid-cols-3">
              {(
                [
                  ['heart_rate', 'monitor.heartRate', 'virtual.history.bpm'],
                  ['hrv_rmssd', 'monitor.hrv', 'monitor.ms'],
                  ['steps', 'monitor.steps', 'monitor.stepsUnit'],
                ] as const
              ).map(([key, title, unit]) => (
                <div key={key}>
                  <h3 className="mb-2 text-lg font-semibold">{t(title)}</h3>
                  <SignalChart
                    start={start}
                    end={end}
                    times={data[key].times}
                    values={data[key].values}
                    unit={t(unit)}
                    summary={t('monitor.signalSummary', { signal: t(title) })}
                  />
                </div>
              ))}
            </div>
          </Section>
        </div>
      )}
    </div>
  )
}

/** Screen 4: the live fasting monitor, which replays a recorded fasting day. */
export function MonitorPage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const isResearchMode = useIsResearchMode()
  const patients = useQuery({ queryKey: ['patients'], queryFn: fetchPatients })
  const row = patients.data?.find((r) => r.patient_id === id)
  const hasRecordedGlucose = row
    ? (row.has_recorded_glucose ?? row.source === 'synthetic')
    : !id.startsWith('LP-')
  const overview = useQuery({
    queryKey: ['replay', id],
    queryFn: () => fetchReplay(id),
    staleTime: Infinity,
    enabled: !isResearchMode && patients.isSuccess && hasRecordedGlucose,
  })
  if (isResearchMode) {
    return (
      <>
        <h2 className="sr-only">{t('screens.monitor')}</h2>
        <EmptyNotice
          icon={Activity}
          body={t('monitor.unavailableResearch')}
          linkTo={`/patients/${id}`}
          linkLabel={t('monitor.backToOverview')}
        />
      </>
    )
  }
  if (patients.isError) {
    return (
      <div className="grid gap-4">
        <h2 className="sr-only">{t('screens.monitor')}</h2>
        <LoadError error={patients.error} onRetry={() => void patients.refetch()} />
      </div>
    )
  }
  if (patients.isSuccess && !hasRecordedGlucose) {
    return (
      <>
        <h2 className="sr-only">{t('screens.monitor')}</h2>
        <EmptyNotice
          icon={Activity}
          body={t('monitor.unavailableNoGlucose')}
          linkTo={`/patients/${id}`}
          linkLabel={t('monitor.backToOverview')}
        />
      </>
    )
  }
  return (
    <div className="grid gap-4">
      <h2 className="sr-only">{t('screens.monitor')}</h2>
      <QueryState query={overview} loadingText={t('monitor.loadingDay')}>
        {(data) => <Monitor key={id} patientId={id} overview={data} />}
      </QueryState>
    </div>
  )
}
