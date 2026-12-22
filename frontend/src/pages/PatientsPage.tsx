import { useQuery } from '@tanstack/react-query'
import { Search, UserPlus } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { fetchPatients } from '@/api/client'
import type { PatientRow } from '@/api/types'
import { Lede, PageHeader } from '@/components/LearnMore'
import { PatientGroup } from '@/components/patients/PatientGroup'
import { QueryState } from '@/components/QueryState'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { WrappingSelect } from '@/components/ui/select'
import { useFastName, useMediaQuery, usePageTitle } from '@/lib/hooks'
import {
  filterPatients,
  PATIENT_SORTS,
  type PatientSort,
  sortPatients,
  STATUS_FILTERS,
  type StatusFilter,
} from '@/lib/patientList'
import { cn } from '@/lib/utils'

/**
 * The search, the filter and the order of the list. They live in the address, so the list looks the
 * same when the doctor comes back from a patient.
 */
function useListView() {
  const [params, setParams] = useSearchParams()
  const change = (name: string, value: string, defaultValue: string) =>
    setParams(
      (current) => {
        if (value === defaultValue) current.delete(name)
        else current.set(name, value)
        return current
      },
      { replace: true },
    )
  return {
    text: params.get('search') ?? '',
    status: STATUS_FILTERS.find((status) => status === params.get('status')) ?? 'all',
    sort: PATIENT_SORTS.find((sort) => sort === params.get('sort')) ?? 'chance',
    setText: (text: string) => change('search', text, ''),
    setStatus: (status: StatusFilter) => change('status', status, 'all'),
    setSort: (sort: PatientSort) => change('sort', sort, 'chance'),
    showAll: () => setParams({}, { replace: true }),
  }
}

type ListView = ReturnType<typeof useListView>

function Toolbar({ rows, view, isWide }: { rows: PatientRow[]; view: ListView; isWide: boolean }) {
  const { t } = useTranslation()
  const searchId = useId()
  const sortId = useId()
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
      <div className="grid min-w-0 flex-1 basis-72 gap-1.5">
        <Label htmlFor={searchId} className="text-base">
          {t('patients.searchLabel')}
        </Label>
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id={searchId}
            type="search"
            autoComplete="off"
            value={view.text}
            onChange={(event) => view.setText(event.target.value)}
            className="pl-10"
          />
        </div>
      </div>
      <div
        role="group"
        aria-label={t('patients.filterLabel')}
        className="gap-1 rounded-xl bg-secondary p-1 max-md:grid max-md:w-full max-md:grid-cols-2 md:flex"
      >
        {STATUS_FILTERS.map((status) => {
          const count =
            status === 'all' ? rows.length : rows.filter((row) => row.plan_status === status).length
          const isActive = view.status === status
          return (
            <button
              key={status}
              type="button"
              aria-pressed={isActive}
              onClick={() => view.setStatus(status)}
              className={cn(
                'flex h-9 items-center gap-1.5 rounded-lg px-3 text-base font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring max-md:h-11 max-md:justify-center',
                isActive
                  ? 'bg-card text-foreground shadow-[0_1px_3px_rgba(16,39,43,0.2)]'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="whitespace-nowrap">
                {status === 'all' ? t('patients.filterAll') : t(`planStatus.${status}`)}
              </span>
              <span className="tabular-nums opacity-75">{count}</span>
            </button>
          )
        })}
      </div>
      {/* On a wide screen, the headings of the table sort the list. */}
      {!isWide && (
        <div className="grid w-full gap-1.5 md:w-80">
          <Label htmlFor={sortId} className="text-base">
            {t('patients.sortLabel')}
          </Label>
          <WrappingSelect
            id={sortId}
            value={view.sort}
            options={PATIENT_SORTS.map((sort) => ({ value: sort, label: t(`patients.sort.${sort}`) }))}
            onValueChange={(value) => view.setSort(value as PatientSort)}
          />
        </div>
      )}
    </div>
  )
}

function EmptyNotice({
  title,
  body,
  children,
}: {
  title: string
  body: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-input/60 p-5">
      <div className="grid gap-1">
        <h3 className="text-lg font-semibold">{title}</h3>
        <p className="max-w-[65ch] text-base text-muted-foreground">{body}</p>
      </div>
      {children}
    </div>
  )
}

function PatientList({ rows }: { rows: PatientRow[] }) {
  const { t, i18n } = useTranslation()
  const fastName = useFastName()
  const view = useListView()
  const captionId = useId()
  const isWide = useMediaQuery('(min-width: 1360px)')

  const shown = sortPatients(
    filterPatients(rows, {
      text: view.text,
      status: view.status,
      fastName: (row) => fastName(row.template_id, row.fast),
    }),
    view.sort,
    i18n.language,
  )
  const isFiltered = view.text.trim() !== '' || view.status !== 'all'
  const localRows = shown.filter((row) => row.source === 'local')
  const syntheticRows = shown.filter((row) => row.source !== 'local')
  const hasLocalPatients = rows.some((row) => row.source === 'local')
  const group = { captionId, isWide, sort: view.sort, onSort: view.setSort }

  return (
    <div className="grid gap-6">
      <Toolbar rows={rows} view={view} isWide={isWide} />
      <p id={captionId} className="text-base text-muted-foreground">
        {hasLocalPatients ? t('patients.captionMixed') : t('patients.caption')}
      </p>
      <p role="status" className={cn('text-base font-medium', !isFiltered && 'sr-only')}>
        {isFiltered && t('patients.shown', { shown: shown.length, total: rows.length })}
      </p>

      {shown.length === 0 && (
        <EmptyNotice title={t('patients.noMatchTitle')} body={t('patients.noMatchBody')}>
          <Button variant="outline" onClick={view.showAll}>
            {t('patients.showAll')}
          </Button>
        </EmptyNotice>
      )}
      {localRows.length > 0 && (
        <PatientGroup title={t('patients.groupLocal')} rows={localRows} {...group} />
      )}
      {!hasLocalPatients && !isFiltered && (
        <PatientGroup title={t('patients.groupLocal')} rows={[]} {...group}>
          <EmptyNotice title={t('patients.emptyLocalTitle')} body={t('patients.emptyLocalBody')}>
            <Link to="/patients/new" className={buttonVariants({ variant: 'outline' })}>
              <UserPlus aria-hidden />
              {t('patients.emptyLocalAction')}
            </Link>
          </EmptyNotice>
        </PatientGroup>
      )}
      {syntheticRows.length > 0 && (
        <PatientGroup title={t('patients.groupSynthetic')} rows={syntheticRows} {...group} />
      )}
    </div>
  )
}

/**
 * Screen 1: the patients who plan to fast. The list starts with the highest predicted chance of low
 * blood sugar, so the patients who need attention first are at the top.
 */
export function PatientsPage() {
  const { t } = useTranslation()
  const patients = useQuery({ queryKey: ['patients'], queryFn: fetchPatients })
  usePageTitle(t('patients.title'))
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader title={t('patients.title')} lede={t('patients.intro')} />
        <Link to="/patients/new" className={cn(buttonVariants(), 'text-base max-md:w-full')}>
          <UserPlus aria-hidden />
          {t('patients.addButton')}
        </Link>
      </div>
      <QueryState query={patients} loadingText={t('patients.loading')}>
        {(rows) => <PatientList rows={rows} />}
      </QueryState>
      <Lede text={t('patients.chanceNote')} className="max-w-[75ch]" />
    </div>
  )
}
