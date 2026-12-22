import {
  CircleCheck,
  CircleDashed,
  CircleDot,
  Droplets,
  FlaskConical,
  Laptop,
  OctagonAlert,
  PencilLine,
  TriangleAlert,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Chance, IdfDarCategory, PlanStatus, RiskWord } from '@/api/types'
import { formatNumber } from '@/lib/format'
import { useChanceText } from '@/lib/hooks'
import { cn } from '@/lib/utils'

type ChanceWithInterval = Chance & {
  interval?: [number, number]
  range?: [number, number]
  percent_interval?: [number, number]
}

function readChanceInterval(chance: Chance): [number, number] | null {
  const c = chance as ChanceWithInterval
  if (Array.isArray(c.percent_interval) && c.percent_interval.length === 2) {
    return [Math.round(c.percent_interval[0]), Math.round(c.percent_interval[1])]
  }
  const raw = Array.isArray(c.interval) ? c.interval : Array.isArray(c.range) ? c.range : null
  if (!raw || raw.length !== 2) return null
  const [low, high] = raw
  if (!Number.isFinite(low) || !Number.isFinite(high)) return null
  const scale = Math.max(Math.abs(low), Math.abs(high)) <= 1 ? 100 : 1
  return [Math.round(low * scale), Math.round(high * scale)]
}

// Every badge has an icon and a word as well as a colour, so that no badge relies on
// colour alone. A badge with a border is kept for states that need attention. Normal states,
// such as a plan that is not started, are plain text with an icon. Red is kept for alerts, so
// a high chance or a high IDF-DAR score is shown in amber with its own icon.

const BASE =
  'inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full border px-3 py-0.5 text-base font-medium whitespace-nowrap [&>svg]:size-4 [&>svg]:shrink-0'

const LEVEL_STYLE: Record<'low' | 'moderate' | 'high', string> = {
  low: 'border-slate-300 bg-slate-50 text-slate-800',
  moderate: 'border-amber-400 bg-amber-50 text-amber-950',
  high: 'border-amber-600 bg-amber-100 text-amber-950',
}

const PLAIN =
  'inline-flex w-fit items-start gap-1.5 text-base [&>svg]:mt-1 [&>svg]:size-4 [&>svg]:shrink-0'

function LevelIcon({ level }: { level: 'low' | 'moderate' | 'high' }) {
  if (level === 'high') return <OctagonAlert aria-hidden />
  if (level === 'moderate') return <TriangleAlert aria-hidden />
  return <CircleDot aria-hidden />
}

const LEVEL_OF_WORD: Record<RiskWord, 'low' | 'moderate' | 'high'> = {
  Low: 'low',
  Moderate: 'moderate',
  High: 'high',
}

export function ChanceBadge({ chance, className }: { chance: Chance; className?: string }) {
  const { t, i18n } = useTranslation()
  const chanceText = useChanceText()
  const level = LEVEL_OF_WORD[chance.word]
  const interval = readChanceInterval(chance)
  return (
    <span className={cn(BASE, LEVEL_STYLE[level], className)}>
      <LevelIcon level={level} />
      <span>
        {chanceText(chance)}
        {interval && (
          <span className="ml-1 font-normal">
            {t('risk.interval', {
              low: formatNumber(interval[0], i18n.language),
              high: formatNumber(interval[1], i18n.language),
            })}
          </span>
        )}
      </span>
    </span>
  )
}

/** A chance as bold text with an icon, for tables and panels that already have a colour. */
export function ChanceText({ chance, className }: { chance: Chance; className?: string }) {
  const { t, i18n } = useTranslation()
  const chanceText = useChanceText()
  const interval = readChanceInterval(chance)
  return (
    <span className="grid gap-0.5">
      <span className={cn(PLAIN, 'font-semibold tabular-nums', className)}>
        <LevelIcon level={LEVEL_OF_WORD[chance.word]} />
        <span className="whitespace-nowrap">{chanceText(chance)}</span>
      </span>
      {interval && (
        <span className="text-base font-normal text-muted-foreground tabular-nums">
          {t('risk.interval', {
            low: formatNumber(interval[0], i18n.language),
            high: formatNumber(interval[1], i18n.language),
          })}
        </span>
      )}
    </span>
  )
}

export function IdfDarBadge({
  category,
  total,
  named = true,
}: {
  category: IdfDarCategory
  total: number
  named?: boolean
}) {
  const { t } = useTranslation()
  // The IDF-DAR category is a standard score, not an alert, so the badge is neutral and the
  // icon and the words carry the level.
  return (
    <span className={cn(BASE, 'border-slate-300 bg-white text-slate-800')}>
      <LevelIcon level={category} />
      {t(named ? 'idfDar.categoryWithPoints' : 'idfDar.categoryPoints', {
        category: t(`idfDar.category.${category}`),
        count: total,
      })}
    </span>
  )
}

/** The IDF-DAR category as plain text with an icon, for the list of patients. */
export function IdfDarText({ category, total }: { category: IdfDarCategory; total: number }) {
  const { t } = useTranslation()
  return (
    <span className={PLAIN}>
      <LevelIcon level={category} />
      {t('idfDar.categoryPoints', { category: t(`idfDar.category.${category}`), count: total })}
    </span>
  )
}

export function PlanStatusBadge({ status }: { status: PlanStatus }) {
  const { t } = useTranslation()
  // Only an approved plan has a badge. A plan that is not started or a draft is plain text.
  const styles: Record<PlanStatus, string> = {
    not_started: cn(PLAIN, 'text-muted-foreground'),
    draft: cn(PLAIN, 'text-sky-900'),
    approved: cn(BASE, 'border-emerald-400 bg-emerald-50 text-emerald-900'),
  }
  const icons: Record<PlanStatus, ReactNode> = {
    not_started: <CircleDashed aria-hidden />,
    draft: <PencilLine aria-hidden />,
    approved: <CircleCheck aria-hidden />,
  }
  return (
    <span className={styles[status]}>
      {icons[status]}
      {t(`planStatus.${status}`)}
    </span>
  )
}

export function SyntheticBadge() {
  const { t } = useTranslation()
  return (
    <span className={cn(BASE, 'border-violet-300 bg-violet-50 text-violet-900')}>
      <FlaskConical aria-hidden />
      {t('notice.synthetic')}
    </span>
  )
}

export function SourceBadge({ source }: { source: string }) {
  const { t } = useTranslation()
  if (source === 'local') {
    return (
      <span className={cn(BASE, 'border-teal-300 bg-teal-50 text-teal-950')}>
        <Laptop aria-hidden />
        {t('patients.sourceLocal')}
      </span>
    )
  }
  return (
    <span className={cn(BASE, 'border-violet-300 bg-violet-50 text-violet-900')}>
      <FlaskConical aria-hidden />
      {t('patients.sourceSynthetic')}
    </span>
  )
}

/** The origin of a patient's data as plain text, for lists in which every row has the same origin. */
export function SourceText({ source }: { source: string }) {
  const { t } = useTranslation()
  const isLocal = source === 'local'
  return (
    <span className={cn(PLAIN, isLocal ? 'text-teal-900' : 'text-violet-900')}>
      {isLocal ? <Laptop aria-hidden /> : <FlaskConical aria-hidden />}
      {t(isLocal ? 'patients.sourceLocal' : 'notice.synthetic')}
    </span>
  )
}

/** Marks a patient whose standard score is high although the estimated chance is low. */
export function ReviewBadge() {
  const { t } = useTranslation()
  return (
    <span className={cn(BASE, 'border-amber-600 bg-amber-100 text-amber-950')}>
      <TriangleAlert aria-hidden />
      {t('patients.reviewBadge')}
    </span>
  )
}

export function DehydrationBadge({ className }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <span className={cn(BASE, 'border-amber-400 bg-amber-50 text-amber-950', className)}>
      <Droplets aria-hidden />
      {t('patients.dehydration')}
    </span>
  )
}
