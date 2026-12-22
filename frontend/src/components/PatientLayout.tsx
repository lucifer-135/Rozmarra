import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, CircleCheck, Pencil } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Outlet, useLocation, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { fetchPatients } from '@/api/client'
import type { PatientRow } from '@/api/types'
import { Avatar } from '@/components/Avatar'
import {
  DehydrationBadge,
  IdfDarBadge,
  PlanStatusBadge,
  SourceBadge,
} from '@/components/badges'
import { DeletePatientDialog } from '@/components/DeletePatientDialog'
import { QueryState } from '@/components/QueryState'
import { buttonVariants } from '@/components/ui/button'
import { formatDate, formatRelativeDay } from '@/lib/format'
import { useFastName, useIsResearchMode, usePageTitle, usePatientName } from '@/lib/hooks'
import { GuardedLink, GuardedNavLink } from '@/lib/unsavedChanges'
import { cn } from '@/lib/utils'

// The tabs follow the order of the doctor's work: review, test, print, then follow the fast.
const TABS = [
  { path: '', key: 'virtualPatient' },
  { path: 'simulator', key: 'simulator' },
  { path: 'plan', key: 'plan' },
  { path: 'monitor', key: 'monitor' },
] as const

const tabClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'relative isolate flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-base font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring',
    isActive ? 'text-primary-foreground' : 'text-foreground/80 hover:bg-primary-soft hover:text-foreground',
  )

function PatientTabs({ row }: { row: PatientRow }) {
  const { t, i18n } = useTranslation()
  const { pathname } = useLocation()
  const isResearchMode = useIsResearchMode()
  const navRef = useRef<HTMLElement>(null)
  const hasRecordedGlucose = row.has_recorded_glucose ?? row.source === 'synthetic'
  const visibleTabs = TABS.filter(
    (tab) => tab.key !== 'monitor' || (hasRecordedGlucose && !isResearchMode),
  )

  // On phones the tabs scroll sideways, so the active tab moves into view. The tabs change their
  // width with the language and when the monitor tab appears.
  useEffect(() => {
    const nav = navRef.current
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!nav || !active) return
    nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2
  }, [pathname, visibleTabs.length, i18n.language])

  return (
    <nav
      ref={navRef}
      aria-label={t('patient.screens')}
      className="no-print relative flex gap-1 overflow-x-auto rounded-2xl bg-card p-1 ring-1 ring-border [scrollbar-width:none] max-md:sticky max-md:top-2 max-md:z-30 max-md:-mx-2 max-md:shadow-[0_6px_20px_rgba(16,39,43,0.14)]"
    >
      {visibleTabs.map((tab) => (
        <GuardedNavLink
          key={tab.key}
          to={`/patients/${row.patient_id}${tab.path && `/${tab.path}`}`}
          end
          viewTransition
          className={tabClass}
        >
          {({ isActive }) => (
            <>
              {/* The teal pill is its own element, so the view transition can slide it from the
                  old tab to the new one while the labels stay in place. */}
              {isActive && (
                <span
                  aria-hidden
                  className="patient-tab-pill absolute inset-0 -z-10 rounded-xl bg-primary"
                />
              )}
              {t(`screens.${tab.key}`)}
              {tab.key === 'plan' && row.plan_status === 'approved' && (
                <CircleCheck
                  aria-hidden
                  className={cn('size-4', isActive ? 'text-white' : 'text-emerald-700')}
                />
              )}
            </>
          )}
        </GuardedNavLink>
      ))}
    </nav>
  )
}

function PatientWorkspace({ row }: { row: PatientRow }) {
  const { t, i18n } = useTranslation()
  const { pathname } = useLocation()
  const fastName = useFastName()
  const patientName = usePatientName()
  const name = patientName(row)
  const activeTab = TABS.find((tab) => tab.path !== '' && pathname.endsWith(`/${tab.path}`)) ?? TABS[0]
  usePageTitle(`${t(`screens.${activeTab.key}`)}: ${name}`)

  return (
    <div className="grid gap-5">
      <GuardedLink
        to="/patients"
        viewTransition
        className="no-print inline-flex w-fit items-center gap-1.5 rounded-md text-base text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {t('patient.backToList')}
      </GuardedLink>

      {/* The name stays on the screen while the doctor scrolls, so that a dose is never changed for
          the wrong patient. On phones only the tabs stay, because the screen is small. */}
      <div className="max-md:contents md:sticky md:top-(--header-height) md:z-30 md:-mx-10 md:flex md:flex-wrap md:items-center md:justify-between md:gap-x-6 md:gap-y-3 md:border-b md:bg-parchment/95 md:px-10 md:py-3 md:backdrop-blur-sm">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={name} className="size-12" />
          <div className="min-w-0">
            <h1 className="text-2xl leading-tight font-semibold">
              {t('patient.nameAndAge', { name, age: row.age })}
            </h1>
            <p className="text-base text-muted-foreground">
              <span>
                {t('patient.fastOn', {
                  fast: fastName(row.template_id, row.fast),
                  date: formatDate(row.fast_date, i18n.language),
                })}
              </span>{' '}
              <span className="whitespace-nowrap">
                ({formatRelativeDay(row.fast_date, i18n.language)})
              </span>
            </p>
          </div>
        </div>
        <PatientTabs row={row} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <IdfDarBadge category={row.idf_dar_category} total={row.idf_dar_total} />
          {row.dehydration_caution && <DehydrationBadge />}
          <PlanStatusBadge status={row.plan_status} />
          <SourceBadge source={row.source} />
        </div>
        {row.source === 'local' && (
          <div className="no-print flex flex-wrap gap-2">
            <GuardedLink
              to={`/patients/${row.patient_id}/edit`}
              className={cn(buttonVariants({ variant: 'outline' }), 'text-base')}
            >
              <Pencil aria-hidden />
              {t('patient.editButton')}
            </GuardedLink>
            <DeletePatientDialog patientId={row.patient_id} patientName={name} />
          </div>
        )}
      </div>
      <Outlet />
    </div>
  )
}

/** The heading of every patient screen, with the tabs that lead to the other screens. */
export function PatientLayout() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const patients = useQuery({ queryKey: ['patients'], queryFn: fetchPatients })

  return (
    <QueryState query={patients}>
      {(rows) => {
        const row = rows.find((r) => r.patient_id === id)
        if (row) return <PatientWorkspace row={row} />
        return (
          <div className="grid gap-4">
            <h1 className="text-[1.75rem] leading-tight font-semibold">{t('patient.notFoundTitle')}</h1>
            <p className="text-base">{t('patient.notFound')}</p>
            <GuardedLink to="/patients" viewTransition className="text-base text-primary underline">
              {t('patient.backToList')}
            </GuardedLink>
          </div>
        )
      }}
    </QueryState>
  )
}
