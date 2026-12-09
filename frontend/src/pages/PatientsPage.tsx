import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ChevronRight, TriangleAlert, UserPlus } from 'lucide-react'
import { Fragment, useId } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { fetchPatients } from '@/api/client'
import type { PatientRow } from '@/api/types'
import {
  ChanceText,
  DehydrationBadge,
  IdfDarText,
  PlanStatusBadge,
  SourceBadge,
} from '@/components/badges'
import { Lede, PageHeader } from '@/components/LearnMore'
import { QueryState } from '@/components/QueryState'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatDate } from '@/lib/format'
import { useFastName, useMediaQuery, usePatientName } from '@/lib/hooks'
import { cn } from '@/lib/utils'

function isHighIdfDarWithLowChance(row: PatientRow): boolean {
  const category = row.idf_dar_category as string
  return (
    (category === 'high' || category === 'very_high') &&
    row.chance_of_low_during_fast.word === 'Low'
  )
}

/**
 * Screen 1: the patients who plan to fast, sorted by the predicted chance of low blood sugar.
 * The sorted column sits next to the name and is the strongest text in each row, so that the
 * eye follows the order of the list.
 */
export function PatientsPage() {
  const { t, i18n } = useTranslation()
  const fastName = useFastName()
  const patientName = usePatientName()
  const isMdUp = useMediaQuery('(min-width: 768px)')
  const baseId = useId()
  const captionId = `${baseId}-caption`
  const localHeadingId = `${baseId}-local`
  const syntheticHeadingId = `${baseId}-synthetic`
  const patients = useQuery({ queryKey: ['patients'], queryFn: fetchPatients })

  const renderChanceDetails = (row: PatientRow, showHighIdfDarWarning = true) => (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-start gap-2">
        <ChanceText chance={row.chance_of_low_during_fast} />
        {showHighIdfDarWarning && isHighIdfDarWithLowChance(row) && (
          <p className="flex max-w-[34ch] items-start gap-1.5 rounded-md border border-amber-400 bg-amber-50 px-2.5 py-1 text-base font-normal whitespace-normal text-amber-950">
            <TriangleAlert aria-hidden className="mt-1 size-4 shrink-0" />
            <span>{t('patients.highIdfDarLowChance')}</span>
          </p>
        )}
      </div>
      {row.has_recorded_glucose === false && (
        <p className="text-base font-normal whitespace-normal text-muted-foreground">
          {t('patients.estimatedWithoutGlucose')}
        </p>
      )}
    </div>
  )

  const renderGroupRows = (groupRows: PatientRow[], headingId: string) =>
    isMdUp ? (
      <Card className="py-2">
        <CardContent className="px-2">
          <Table aria-labelledby={headingId} aria-describedby={captionId} className="text-[1rem]">
            <TableHeader>
              <TableRow>
                <TableHead className="text-[1rem] whitespace-normal">{t('patients.columns.patient')}</TableHead>
                <TableHead className="text-[1rem] whitespace-normal" aria-sort="descending">
                  <span className="inline-flex max-w-[11rem] items-end gap-1">
                    {t('patients.columns.chance')}
                    <ArrowDown aria-hidden className="mb-1 size-4 shrink-0" />
                  </span>
                </TableHead>
                <TableHead className="text-[1rem] whitespace-normal">{t('patients.columns.fast')}</TableHead>
                <TableHead className="text-[1rem] whitespace-normal">{t('patients.columns.idfDar')}</TableHead>
                <TableHead className="text-[1rem] whitespace-normal">{t('patients.columns.status')}</TableHead>
                <TableHead className="text-[1rem] whitespace-normal">{t('patients.columns.notes')}</TableHead>
                <TableHead className="text-[1rem] whitespace-normal">
                  {t('patients.columns.open')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groupRows.map((row) => {
                const showHighIdfDarWarning = isHighIdfDarWithLowChance(row)
                return (
                  <Fragment key={row.patient_id}>
                    <TableRow className={showHighIdfDarWarning ? 'border-b-0' : undefined}>
                      <TableCell className="py-3 whitespace-normal">
                        <div className="grid gap-1.5">
                          <Link
                            to={`/patients/${row.patient_id}`}
                            className="w-fit font-medium text-primary underline-offset-4 hover:underline"
                          >
                            {t('patient.nameAndAge', { name: patientName(row), age: row.age })}
                          </Link>
                          <SourceBadge source={row.source} />
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {renderChanceDetails(row, false)}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <div>{fastName(row.template_id, row.fast)}</div>
                        <div className="text-muted-foreground">
                          {formatDate(row.fast_date, i18n.language)}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <IdfDarText category={row.idf_dar_category} total={row.idf_dar_total} />
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <PlanStatusBadge status={row.plan_status} />
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {row.dehydration_caution ? (
                          <DehydrationBadge />
                        ) : (
                          <span className="text-muted-foreground">{t('patients.noNotes')}</span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <Link
                          to={`/patients/${row.patient_id}/simulator`}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-primary underline-offset-4 hover:underline"
                        >
                          {t('patients.testPlan')}{' '}
                          <span className="sr-only">
                            {t('patients.forPatient', { name: patientName(row) })}
                          </span>
                          <ChevronRight aria-hidden className="size-4 shrink-0" />
                        </Link>
                      </TableCell>
                    </TableRow>
                    {showHighIdfDarWarning && (
                      <TableRow
                        key={`${row.patient_id}-warning`}
                        role="none"
                        className="hover:bg-transparent"
                      >
                        <TableCell role="none" colSpan={7} className="pt-0 pb-3 whitespace-normal">
                          <p className="flex items-start gap-1.5 rounded-md border border-amber-400 bg-amber-50 px-2.5 py-1.5 text-base font-normal text-amber-950">
                            <TriangleAlert aria-hidden className="mt-1 size-4 shrink-0" />
                            <span>{t('patients.highIdfDarLowChance')}</span>
                          </p>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    ) : (
      <ul aria-labelledby={headingId} className="grid gap-4">
        {groupRows.map((row) => (
          <li key={row.patient_id}>
            <Card className="py-4">
              <CardContent className="grid gap-4 px-5 text-base">
                <div className="grid gap-1.5">
                  <Link
                    to={`/patients/${row.patient_id}`}
                    className="w-fit text-lg font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {t('patient.nameAndAge', { name: patientName(row), age: row.age })}
                  </Link>
                  <SourceBadge source={row.source} />
                </div>
                <dl className="grid gap-3">
                  <div className="grid gap-1">
                    <dt className="text-muted-foreground">{t('patients.columns.chance')}</dt>
                    <dd>{renderChanceDetails(row)}</dd>
                  </div>
                  <div className="grid gap-1">
                    <dt className="text-muted-foreground">{t('patients.columns.fast')}</dt>
                    <dd>
                      <div>{fastName(row.template_id, row.fast)}</div>
                      <div className="text-muted-foreground">
                        {formatDate(row.fast_date, i18n.language)}
                      </div>
                    </dd>
                  </div>
                  <div className="grid gap-1">
                    <dt className="text-muted-foreground">{t('patients.columns.idfDar')}</dt>
                    <dd>
                      <IdfDarText category={row.idf_dar_category} total={row.idf_dar_total} />
                    </dd>
                  </div>
                  <div className="grid gap-1">
                    <dt className="text-muted-foreground">{t('patients.columns.status')}</dt>
                    <dd>
                      <PlanStatusBadge status={row.plan_status} />
                    </dd>
                  </div>
                  <div className="grid gap-1">
                    <dt className="text-muted-foreground">{t('patients.columns.notes')}</dt>
                    <dd>
                      {row.dehydration_caution ? (
                        <DehydrationBadge />
                      ) : (
                        <span className="text-muted-foreground">{t('patients.noNotes')}</span>
                      )}
                    </dd>
                  </div>
                </dl>
                <Link
                  to={`/patients/${row.patient_id}/simulator`}
                  className="inline-flex w-fit items-center gap-1 rounded-md py-1 font-medium text-primary underline-offset-4 hover:underline"
                >
                  {t('patients.testPlan')}{' '}
                  <span className="sr-only">
                    {t('patients.forPatient', { name: patientName(row) })}
                  </span>
                  <ChevronRight aria-hidden className="size-4" />
                </Link>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    )

  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader title={t('patients.title')} lede={t('patients.intro')} />
        <Link to="/patients/new" className={cn(buttonVariants(), 'h-11 px-5 text-base')}>
          <UserPlus aria-hidden />
          {t('patients.addButton')}
        </Link>
      </div>
      <QueryState query={patients} loadingText={t('patients.loading')}>
        {(rows) => {
          const byChanceDesc = (a: PatientRow, b: PatientRow) =>
            b.chance_of_low_during_fast.value - a.chance_of_low_during_fast.value
          const localRows = rows.filter((row) => row.source === 'local').sort(byChanceDesc)
          const syntheticRows = rows.filter((row) => row.source !== 'local').sort(byChanceDesc)
          const hasLocal = localRows.length > 0
          return (
            <div className="flex flex-col gap-6">
              <p
                id={captionId}
                className={cn(
                  'text-base text-muted-foreground',
                  isMdUp ? 'order-last' : 'order-first',
                )}
              >
                {hasLocal ? t('patients.captionMixed') : t('patients.caption')}
              </p>

              <section aria-labelledby={localHeadingId} className="grid gap-3">
                <h2 id={localHeadingId} className="text-2xl font-semibold tracking-[-0.015em]">
                  {t('patients.groupLocal')}
                </h2>
                {hasLocal ? (
                  renderGroupRows(localRows, localHeadingId)
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-[18px] bg-card p-6 ring-1 ring-black/[0.06]">
                    <div className="grid gap-1">
                      <h3 className="text-lg font-semibold">{t('patients.emptyLocalTitle')}</h3>
                      <p className="max-w-[65ch] text-base text-muted-foreground">
                        {t('patients.emptyLocalBody')}
                      </p>
                    </div>
                    <Link
                      to="/patients/new"
                      className={cn(buttonVariants({ variant: 'outline' }), 'text-base')}
                    >
                      <UserPlus aria-hidden />
                      {t('patients.emptyLocalAction')}
                    </Link>
                  </div>
                )}
              </section>

              {syntheticRows.length > 0 && (
                <section aria-labelledby={syntheticHeadingId} className="grid gap-3">
                  <h2 id={syntheticHeadingId} className="text-2xl font-semibold tracking-[-0.015em]">
                    {t('patients.groupSynthetic')}
                  </h2>
                  {renderGroupRows(syntheticRows, syntheticHeadingId)}
                </section>
              )}
            </div>
          )
        }}
      </QueryState>
      <Lede text={t('patients.chanceNote')} className="max-w-[70ch] [&_p:first-child]:text-base" />
    </div>
  )
}
