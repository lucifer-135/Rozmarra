import { ArrowDown, ArrowRight, ArrowUp, TriangleAlert } from 'lucide-react'
import { type ReactNode, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { PatientRow } from '@/api/types'
import { Avatar } from '@/components/Avatar'
import {
  ChanceText,
  DehydrationBadge,
  IdfDarText,
  PlanStatusBadge,
  ReviewBadge,
  SourceText,
} from '@/components/badges'
import { buttonVariants } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatDate, formatRelativeDay } from '@/lib/format'
import { useFastName, usePatientName } from '@/lib/hooks'
import { NEXT_STEP_LABELS, nextStep, type PatientSort } from '@/lib/patientList'
import { cn } from '@/lib/utils'

/** A high standard score with a low estimate needs a second look, because the two disagree. */
function needsReview(row: PatientRow): boolean {
  return row.idf_dar_category === 'high' && row.chance_of_low_during_fast.word === 'Low'
}

function ChanceDetails({ row }: { row: PatientRow }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-1">
      <ChanceText chance={row.chance_of_low_during_fast} />
      {row.has_recorded_glucose === false && (
        <p className="max-w-[30ch] text-base text-muted-foreground">
          {t('patients.estimatedWithoutGlucose')}
        </p>
      )}
    </div>
  )
}

function FastAndDate({ row }: { row: PatientRow }) {
  const { i18n } = useTranslation()
  const fastName = useFastName()
  return (
    <div>
      <p className="font-medium">{fastName(row.template_id, row.fast)}</p>
      <p className="whitespace-nowrap">{formatDate(row.fast_date, i18n.language)}</p>
      <p className="text-muted-foreground">{formatRelativeDay(row.fast_date, i18n.language)}</p>
    </div>
  )
}

function Cautions({ row }: { row: PatientRow }) {
  const { t } = useTranslation()
  if (!needsReview(row) && !row.dehydration_caution) {
    return <span className="text-muted-foreground">{t('patients.noNotes')}</span>
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {needsReview(row) && <ReviewBadge />}
      {/* The badge may wrap, so that the table fits on a small laptop. */}
      {row.dehydration_caution && <DehydrationBadge className="shrink rounded-2xl whitespace-normal" />}
    </div>
  )
}

function NextStepLink({ row, className }: { row: PatientRow; className?: string }) {
  const { t } = useTranslation()
  const patientName = usePatientName()
  const step = nextStep(row.plan_status)
  return (
    <Link
      to={`/patients/${row.patient_id}${step.path}`}
      // The link lies above the name link, which covers the whole row.
      className={cn('relative z-10 inline-flex items-center gap-1.5', className)}
    >
      <span>
        {t(NEXT_STEP_LABELS[step.key])}{' '}
        <span className="sr-only">{t('patients.forPatient', { name: patientName(row) })}</span>
      </span>
      <ArrowRight aria-hidden className="size-4 shrink-0" />
    </Link>
  )
}

function PatientIdentity({ row }: { row: PatientRow }) {
  const { t } = useTranslation()
  const patientName = usePatientName()
  const name = patientName(row)
  return (
    <div className="flex items-center gap-3">
      <Avatar name={name} />
      <div className="flex flex-col">
        <Link
          to={`/patients/${row.patient_id}`}
          // The link covers the whole row, so the doctor can click anywhere in it.
          className="rounded-sm text-base font-semibold text-foreground outline-none after:absolute after:inset-0 after:rounded-xl hover:text-primary hover:underline focus-visible:after:ring-3 focus-visible:after:ring-ring focus-visible:after:ring-inset"
        >
          {t('patient.nameAndAge', { name, age: row.age })}
        </Link>
        <SourceText source={row.source} />
      </div>
    </div>
  )
}

function SortableHead({
  sort,
  activeSort,
  direction,
  onSort,
  children,
}: {
  sort: PatientSort
  activeSort: PatientSort
  direction: 'ascending' | 'descending'
  onSort: (sort: PatientSort) => void
  children: ReactNode
}) {
  const isActive = sort === activeSort
  const Arrow = direction === 'ascending' ? ArrowUp : ArrowDown
  return (
    <TableHead
      aria-sort={isActive ? direction : undefined}
      className="px-3 py-2 align-bottom text-base whitespace-normal"
    >
      <button
        type="button"
        onClick={() => onSort(sort)}
        className={cn(
          'rounded-md text-left outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring',
          isActive && 'font-semibold text-foreground',
        )}
      >
        {children}
        <Arrow
          aria-hidden
          className={cn('mb-0.5 ml-1 inline size-4 align-middle', !isActive && 'opacity-40')}
        />
      </button>
    </TableHead>
  )
}

interface GroupProps {
  rows: PatientRow[]
  headingId: string
  captionId: string
  sort: PatientSort
  onSort: (sort: PatientSort) => void
}

function PatientTable({ rows, headingId, captionId, sort, onSort }: GroupProps) {
  const { t } = useTranslation()
  const head = 'px-3 py-2 align-bottom text-base whitespace-normal'
  const cell = 'px-3 py-3.5 whitespace-normal'
  return (
    <div className="rounded-2xl bg-card px-2 pt-1 ring-1 ring-border">
      <Table aria-labelledby={headingId} aria-describedby={captionId} className="table-fixed text-base">
        {/* Fixed widths keep the columns of the two groups in line with each other. */}
        <colgroup>
          <col className="w-[23%]" />
          <col className="w-[15%]" />
          <col className="w-[14%]" />
          <col className="w-[13.5%]" />
          <col className="w-[15.5%]" />
          <col className="w-[19%]" />
        </colgroup>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <SortableHead sort="name" activeSort={sort} direction="ascending" onSort={onSort}>
              {t('patients.columns.patient')}
            </SortableHead>
            <SortableHead sort="chance" activeSort={sort} direction="descending" onSort={onSort}>
              {t('patients.columns.chance')}
            </SortableHead>
            <SortableHead sort="date" activeSort={sort} direction="ascending" onSort={onSort}>
              {t('patients.columns.fast')}
            </SortableHead>
            <SortableHead sort="idfDar" activeSort={sort} direction="descending" onSort={onSort}>
              {t('patients.columns.idfDar')}
            </SortableHead>
            <TableHead className={head}>{t('patients.columns.notes')}</TableHead>
            <TableHead className={head}>{t('patients.columns.status')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.patient_id} className="relative hover:bg-primary-soft/40">
              <TableCell className={cell}>
                <PatientIdentity row={row} />
              </TableCell>
              <TableCell className={cell}>
                <ChanceDetails row={row} />
              </TableCell>
              <TableCell className={cell}>
                <FastAndDate row={row} />
              </TableCell>
              <TableCell className={cell}>
                <IdfDarText category={row.idf_dar_category} total={row.idf_dar_total} />
              </TableCell>
              <TableCell className={cell}>
                <Cautions row={row} />
              </TableCell>
              <TableCell className={cell}>
                <div className="flex flex-col items-start gap-1">
                  <PlanStatusBadge status={row.plan_status} />
                  <NextStepLink
                    row={row}
                    className="rounded-md font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring"
                  />
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function CardFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function PatientCards({ rows, headingId }: Pick<GroupProps, 'rows' | 'headingId'>) {
  const { t } = useTranslation()
  return (
    <ul aria-labelledby={headingId} className="grid gap-3 lg:grid-cols-2">
      {rows.map((row) => (
        <li
          key={row.patient_id}
          className="relative grid content-start gap-4 rounded-2xl bg-card p-4 text-base ring-1 ring-border"
        >
          <PatientIdentity row={row} />
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <CardFact label={t('patients.columns.chance')}>
              <ChanceDetails row={row} />
            </CardFact>
            <CardFact label={t('patients.columns.fast')}>
              <FastAndDate row={row} />
            </CardFact>
            <CardFact label={t('patients.columns.idfDar')}>
              <IdfDarText category={row.idf_dar_category} total={row.idf_dar_total} />
            </CardFact>
            <CardFact label={t('patients.columns.status')}>
              <PlanStatusBadge status={row.plan_status} />
            </CardFact>
            <div className="col-span-2">
              <CardFact label={t('patients.columns.notes')}>
                <Cautions row={row} />
              </CardFact>
            </div>
          </dl>
          <NextStepLink
            row={row}
            className={cn(buttonVariants({ variant: 'outline' }), 'mt-auto w-full text-base')}
          />
        </li>
      ))}
    </ul>
  )
}

/** One group of patients: a table on a wide screen and a stack of cards on a small one. */
export function PatientGroup({
  title,
  isWide,
  children,
  ...group
}: Omit<GroupProps, 'headingId'> & { title: string; isWide: boolean; children?: ReactNode }) {
  const { t } = useTranslation()
  const headingId = useId()
  const reviewCount = group.rows.filter(needsReview).length
  return (
    <section aria-labelledby={headingId} className="grid gap-3">
      <h2 id={headingId} className="text-xl font-semibold">
        {title}
      </h2>
      {reviewCount > 0 && (
        <p className="flex items-start gap-2 text-base text-amber-950">
          <TriangleAlert aria-hidden className="mt-1 size-4 shrink-0 text-amber-700" />
          {t('patients.reviewNote', { count: reviewCount })}
        </p>
      )}
      {group.rows.length > 0 &&
        (isWide ? (
          <PatientTable headingId={headingId} {...group} />
        ) : (
          <PatientCards headingId={headingId} rows={group.rows} />
        ))}
      {children}
    </section>
  )
}
