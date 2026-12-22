import { useQuery } from '@tanstack/react-query'
import { ArrowRight, FileText, FlaskConical, HandHeart, Pill, ShieldAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { fetchPatients } from '@/api/client'
import { COLOURS } from '@/charts/theme'
import { Avatar } from '@/components/Avatar'
import { ChanceText, PlanStatusBadge, SourceText } from '@/components/badges'
import { LearnMore, Lede } from '@/components/LearnMore'
import { QueryState } from '@/components/QueryState'
import { buttonVariants } from '@/components/ui/button'
import { formatAxisTime, formatDate } from '@/lib/format'
import {
  useFastName,
  useIsResearchMode,
  usePageTitle,
  usePatientName,
  useTemplates,
} from '@/lib/hooks'
import { NEXT_STEP_LABELS, nextStep } from '@/lib/patientList'
import { splitLede } from '@/lib/text'
import { cn } from '@/lib/utils'

// The home page introduces Rozmarra to a doctor or a judge who opens the dashboard for the
// first time. Its picture is one fasting day with the fasting window in the same indigo as the
// charts and the printed plan, so that the colour of the fast is learnt here first.

// The illustration covers 5:00 am to 11:00 pm and 40 to 250 mg/dL. Its values are invented
// for the picture and do not come from any patient.
const FIRST_HOUR = 5
const HOURS = 18
const GLUCOSE_MIN = 40
const GLUCOSE_MAX = 250
const FAST_START = 6.25
const FAST_END = 20.25
const NOW = 15
const MEASURED: [number, number][] = [
  [5, 140], [6, 152], [7, 168], [8, 151], [9, 129], [10, 118], [11, 111],
  [12, 104], [13, 97], [14, 90], [15, 82],
]
const FORECAST: [number, number][] = [[15, 82], [15.5, 76], [16, 71], [16.5, 67], [17, 66]]

const x = (hour: number) => ((hour - FIRST_HOUR) / HOURS) * 100
const y = (glucose: number) => ((GLUCOSE_MAX - glucose) / (GLUCOSE_MAX - GLUCOSE_MIN)) * 100
const path = (points: [number, number][]) =>
  points.map(([h, g], i) => `${i ? 'L' : 'M'}${x(h) * 10},${y(g) * 10}`).join(' ')

/** The hour as an axis label in the language of the dashboard, for example "6 am". */
function hourLabel(hour: number, language: string) {
  return formatAxisTime(new Date(2026, 9, 28, hour).getTime(), language)
}

/**
 * One fasting day drawn with HTML and a stretched SVG path, so that every label stays at the
 * 16-pixel minimum text size on a phone as well as on a large screen.
 */
function FastingDayFigure() {
  const { t, i18n } = useTranslation()
  const isResearchMode = useIsResearchMode()
  const language = i18n.language
  const nowGlucose = MEASURED[MEASURED.length - 1][1]
  const caption = splitLede(
    t(isResearchMode ? 'home.figure.captionResearch' : 'home.figure.caption'),
  )
  const summary = t(isResearchMode ? 'home.figure.summaryResearch' : 'home.figure.summary')
  return (
    <figure className="m-0 grid gap-3">
      <div aria-hidden="true" className="rounded-3xl bg-card p-5 pb-4 shadow-[0_24px_60px_-28px_rgba(14,61,67,0.45)] ring-1 ring-border md:p-7 md:pb-5">
        <div className="relative ml-14 h-14 text-base font-medium text-fast sm:h-8">
          <span
            className="absolute bottom-7 whitespace-nowrap sm:bottom-1"
            style={{ left: `${x(FAST_START)}%` }}
          >
            {t('home.figure.start')}
          </span>
          <span
            className="absolute bottom-1 whitespace-nowrap"
            style={{ right: `${100 - x(FAST_END)}%` }}
          >
            {t('home.figure.end')}
          </span>
        </div>
        <div className="flex gap-2">
          <div className="relative w-12 shrink-0 text-right text-base text-muted-foreground">
            <span className="-mt-1 block">mg/dL</span>
            {[180, 70].map((value) => (
              <span key={value} className="absolute right-0 -translate-y-1/2" style={{ top: `${y(value)}%` }}>
                {value}
              </span>
            ))}
          </div>
          <div className="relative h-56 flex-1 border-b border-l sm:h-72">
            <div
              className="absolute inset-x-0"
              style={{
                top: `${y(180)}%`,
                height: `${y(70) - y(180)}%`,
                backgroundColor: COLOURS.targetRange,
              }}
            />
            <div
              className="absolute inset-y-0 border-x border-fast/40 bg-fast/10"
              style={{ left: `${x(FAST_START)}%`, width: `${x(FAST_END) - x(FAST_START)}%` }}
            />
            <div
              className="absolute inset-x-0 border-t-2 border-dashed"
              style={{ top: `${y(70)}%`, borderColor: COLOURS.low }}
            />
            <svg
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
              className="motion-reveal absolute inset-0 size-full overflow-visible"
            >
              <path
                d={path(MEASURED)}
                fill="none"
                stroke={COLOURS.measured}
                strokeWidth={2.5}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={path(FORECAST)}
                fill="none"
                stroke={COLOURS.measured}
                strokeWidth={2.5}
                strokeDasharray="6 5"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {!isResearchMode && (
              <>
                <span
                  className="motion-fade-in-late absolute size-0 -translate-x-1/2 -translate-y-full border-x-[9px] border-b-[14px] border-x-transparent"
                  style={{
                    left: `${x(NOW)}%`,
                    top: `calc(${y(nowGlucose)}% - 6px)`,
                    borderBottomColor: COLOURS.alert,
                  }}
                />
                {/* The label sits above the triangle, where the falling line never passes. */}
                <span
                  className="motion-fade-in-late absolute -translate-x-1/2 -translate-y-full text-base font-medium whitespace-nowrap"
                  style={{ left: `${x(NOW)}%`, top: `calc(${y(nowGlucose)}% - 22px)`, color: COLOURS.alert }}
                >
                  {t('home.figure.alert')}
                </span>
              </>
            )}
            <span
              className="motion-fade-in-late absolute text-base whitespace-nowrap text-muted-foreground"
              style={{ left: `${x(16)}%`, top: `calc(${y(66)}% + 4px)` }}
            >
              {t('home.figure.forecast')}
            </span>
          </div>
        </div>
        <div className="relative ml-14 h-7 text-base text-muted-foreground">
          {[6, 12, 18].map((hour) => (
            <span
              key={hour}
              className="absolute top-1 -translate-x-1/2 whitespace-nowrap"
              style={{ left: `${x(hour)}%` }}
            >
              {hourLabel(hour, language)}
            </span>
          ))}
        </div>
      </div>
      <figcaption className="text-base text-muted-foreground">
        <span>{caption.visible}</span>
        <span className="sr-only"> {summary}</span>
        {caption.hidden && (
          <LearnMore className="mt-1">
            <p>{caption.hidden}</p>
          </LearnMore>
        )}
      </figcaption>
    </figure>
  )
}

const STEPS = [
  { key: 'patients', path: null },
  { key: 'add', path: 'new' },
  { key: 'virtual', path: '' },
  { key: 'simulator', path: 'simulator' },
  { key: 'monitor', path: 'monitor' },
  { key: 'plan', path: 'plan' },
] as const

/** The screens in the order of the doctor's work. The order matters, so it is numbered. */
function Steps() {
  const { t } = useTranslation()
  const patientName = usePatientName()
  const isResearchMode = useIsResearchMode()
  const patients = useQuery({ queryKey: ['patients'], queryFn: fetchPatients })
  // The first patient in the list needs attention first, so the links open that patient. The
  // printed plan needs an approved plan, so its link prefers a patient whose plan is approved.
  const first = patients.data?.[0]
  const firstWithGlucose =
    patients.data?.find((row) => row.has_recorded_glucose ?? row.source === 'synthetic') ?? first
  const withPlan = patients.data?.find((row) => row.plan_status === 'approved') ?? first
  const visibleSteps = isResearchMode ? STEPS.filter((s) => s.key !== 'monitor') : STEPS
  const linkClass =
    'w-fit rounded-sm py-1 font-medium text-primary-on-tile underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-white'
  const stepLinkKeys = {
    virtual: 'home.steps.openVirtual',
    simulator: 'home.steps.openSimulator',
    monitor: 'home.steps.openMonitor',
    plan: 'home.steps.openPlan',
  } as const
  return (
    <ol role="list" className="grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
      {visibleSteps.map((step, index) => {
        let link: ReactNode = null
        if (step.key === 'patients') {
          link = (
            <Link to="/patients" className={linkClass}>
              {t('home.steps.openPatients')}
            </Link>
          )
        } else if (step.key === 'add') {
          link = (
            <Link to="/patients/new" className={linkClass}>
              {t('home.steps.openAdd')}
            </Link>
          )
        } else {
          const patient =
            step.key === 'plan' ? withPlan : step.key === 'monitor' ? firstWithGlucose : first
          if (patient) {
            const to = step.path
              ? `/patients/${patient.patient_id}/${step.path}`
              : `/patients/${patient.patient_id}`
            link = (
              <Link to={to} className={linkClass}>
                {t(stepLinkKeys[step.key], { name: patientName(patient) })}
              </Link>
            )
          }
        }
        const { visible: summary, hidden: more } = splitLede(t(`home.steps.items.${step.key}.body`))
        return (
          <li key={step.key} className="grid content-start gap-3 border-t border-white/25 pt-5">
            <div className="flex items-start gap-3">
              <span
                aria-hidden
                className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-on-tile text-base font-semibold text-tile"
              >
                {index + 1}
              </span>
              <h3 className="text-xl leading-8 font-semibold">
                {t(`home.steps.items.${step.key}.title`)}
              </h3>
            </div>
            <p className="text-base text-on-tile-muted">{summary}</p>
            {more && (
              <LearnMore className="[&>summary]:text-primary-on-tile [&>div]:text-on-tile-muted">
                <p>{more}</p>
              </LearnMore>
            )}
            {link}
          </li>
        )
      })}
    </ol>
  )
}

function Fasts() {
  const { t, i18n } = useTranslation()
  const templates = useTemplates()
  const names = [
    ...new Set(
      (templates.data ?? []).map((template) =>
        i18n.language === 'hi' ? template.name_hi.split(':')[0] : template.short_name,
      ),
    ),
  ]
  return (
    <section aria-labelledby="home-fasts" className="grid content-start gap-4">
      <h2 id="home-fasts" className="text-2xl font-semibold md:text-3xl">
        {t('home.fasts.title')}
      </h2>
      <Lede text={t('home.fasts.description')} />
      <ul role="list" className="flex flex-wrap gap-2">
        {names.map((name) => (
          <li key={name} className="rounded-full bg-fast-soft px-4 py-2 text-base font-medium text-fast">
            {name}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Safety() {
  const { t } = useTranslation()
  const items = [
    { key: 'medicines', icon: Pill },
    { key: 'judge', icon: HandHeart },
    { key: 'ai', icon: FileText },
    { key: 'prototype', icon: FlaskConical },
  ] as const
  return (
    <section aria-labelledby="home-safety" className="grid content-start gap-4">
      <h2 id="home-safety" className="text-2xl font-semibold md:text-3xl">
        {t('home.safety.title')}
      </h2>
      <ul role="list" className="grid gap-3">
        {items.map(({ key, icon: Icon }) => (
          <li key={key} className="flex items-start gap-3 text-base">
            <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
            {t(`home.safety.${key}`)}
          </li>
        ))}
      </ul>
    </section>
  )
}

const WORKLIST_LENGTH = 4

/** The first patients of the list, each with the step that the doctor would take next. */
function Worklist() {
  const { t, i18n } = useTranslation()
  const patientName = usePatientName()
  const fastName = useFastName()
  const patients = useQuery({ queryKey: ['patients'], queryFn: fetchPatients })
  if (patients.data?.length === 0) return null
  return (
    <section aria-labelledby="home-worklist" className="grid gap-5">
      <div className="grid gap-1.5">
        <h2 id="home-worklist" className="text-2xl font-semibold md:text-3xl">
          {t('home.worklist.title')}
        </h2>
        <p className="max-w-[70ch] text-base text-muted-foreground">
          {t('home.worklist.description')}
        </p>
      </div>
      <QueryState query={patients} loadingText={t('patients.loading')}>
        {(rows) => (
          <ul role="list" className="overflow-hidden rounded-2xl bg-card text-base ring-1 ring-border">
            {rows.slice(0, WORKLIST_LENGTH).map((row) => {
              const name = patientName(row)
              const step = nextStep(row.plan_status)
              return (
                <li key={row.patient_id} className="border-t first:border-t-0">
                  <Link
                    to={`/patients/${row.patient_id}${step.path}`}
                    className="group grid gap-x-6 gap-y-3 px-4 py-4 outline-none hover:bg-primary-soft focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset sm:grid-cols-2 sm:px-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,0.8fr)_minmax(0,1fr)] lg:items-center"
                  >
                    <span className="flex items-center gap-3">
                      <Avatar name={name} />
                      <span className="grid">
                        <span className="font-semibold">
                          {t('patient.nameAndAge', { name, age: row.age })}
                        </span>
                        <span className="text-muted-foreground">
                          {t('patient.fastOn', {
                            fast: fastName(row.template_id, row.fast),
                            date: formatDate(row.fast_date, i18n.language),
                          })}
                        </span>
                        <SourceText source={row.source} />
                      </span>
                    </span>
                    <span className="grid content-start gap-0.5">
                      <span className="text-muted-foreground">{t('home.worklist.chance')}</span>
                      <ChanceText chance={row.chance_of_low_during_fast} />
                    </span>
                    <span className="flex">
                      <PlanStatusBadge status={row.plan_status} />
                    </span>
                    <span className="flex items-center gap-1.5 font-medium text-primary group-hover:underline sm:justify-self-end">
                      {t(NEXT_STEP_LABELS[step.key])}
                      <ArrowRight aria-hidden className="size-4 shrink-0" />
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </QueryState>
    </section>
  )
}

/** The home page: what Rozmarra does, the patients to continue with, and the workflow. */
export function HomePage() {
  const { t } = useTranslation()
  usePageTitle(undefined)
  const action = 'h-12 px-6 text-base max-sm:w-full'
  return (
    <div>
      <section className="px-4 pt-10 pb-12 md:px-10 md:pt-16 md:pb-16">
        <div className="mx-auto grid max-w-[80rem] items-center gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
          <div className="grid gap-6">
            <h1 className="text-[2.25rem] leading-[1.1] font-semibold tracking-[-0.025em] sm:text-5xl xl:text-[3.5rem]">
              {t('home.title')}
            </h1>
            <p className="max-w-[54ch] text-lg text-muted-foreground">{t('home.lead')}</p>
            <div className="flex flex-wrap gap-3">
              <Link to="/patients" className={cn(buttonVariants(), action)}>
                {t('home.openPatients')}
              </Link>
              <Link to="/patients/new" className={cn(buttonVariants({ variant: 'outline' }), action)}>
                {t('home.addPatient')}
              </Link>
            </div>
          </div>
          <FastingDayFigure />
        </div>
        <div className="mx-auto mt-10 flex max-w-[80rem] items-start gap-3 rounded-2xl bg-secondary p-5 text-base">
          <ShieldAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="grid gap-1.5">
            <p className="font-semibold">{t('home.prototypeNotice')}</p>
            <p className="max-w-[90ch]">{t('home.limitsNotice')}</p>
            <Link
              to="/about"
              className="w-fit rounded-sm py-0.5 font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring"
            >
              {t('home.readAbout')}
            </Link>
          </div>
        </div>
      </section>

      <div className="px-4 pb-14 md:px-10 md:pb-20">
        <div className="mx-auto max-w-[80rem]">
          <Worklist />
        </div>
      </div>

      <section
        aria-labelledby="home-steps"
        className="bg-tile px-4 py-14 text-white md:px-10 md:py-20"
      >
        <div className="mx-auto grid max-w-[80rem] gap-10">
          <div className="grid gap-2">
            <h2 id="home-steps" className="text-3xl font-semibold tracking-[-0.02em] md:text-4xl">
              {t('home.steps.title')}
            </h2>
            <p className="max-w-[60ch] text-lg text-on-tile-muted">{t('home.steps.description')}</p>
          </div>
          <Steps />
        </div>
      </section>

      <div className="px-4 py-14 md:px-10 md:py-20">
        <div className="mx-auto grid max-w-[80rem] gap-12 lg:grid-cols-2">
          <Fasts />
          <Safety />
        </div>
      </div>
    </div>
  )
}
