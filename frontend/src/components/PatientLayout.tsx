import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Pencil } from 'lucide-react'
import { Outlet, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { fetchPatients } from '@/api/client'
import {
  DehydrationBadge,
  IdfDarBadge,
  PlanStatusBadge,
  SourceBadge,
} from '@/components/badges'
import { DeletePatientDialog } from '@/components/DeletePatientDialog'
import { QueryState } from '@/components/QueryState'
import { buttonVariants } from '@/components/ui/button'
import { formatDate } from '@/lib/format'
import { useFastName, useIsResearchMode, usePatientName } from '@/lib/hooks'
import { GuardedLink, GuardedNavLink } from '@/lib/unsavedChanges'
import { cn } from '@/lib/utils'

const TABS = [
  { path: '', key: 'virtualPatient' },
  { path: 'simulator', key: 'simulator' },
  { path: 'monitor', key: 'monitor' },
  { path: 'plan', key: 'plan' },
] as const

// The screens of a patient sit in one row of pills, like a segmented control.
const tabClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'relative isolate rounded-full px-4 py-2 text-base font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50',
    isActive ? 'text-background' : 'text-foreground/80 hover:text-foreground',
  )

/** The heading of every patient screen, with the tabs that lead to the other screens. */
export function PatientLayout() {
  const { id = '' } = useParams()
  const { t, i18n } = useTranslation()
  const fastName = useFastName()
  const patientName = usePatientName()
  const isResearchMode = useIsResearchMode()
  const patients = useQuery({ queryKey: ['patients'], queryFn: fetchPatients })

  return (
    <QueryState query={patients}>
      {(rows) => {
        const row = rows.find((r) => r.patient_id === id)
        if (!row) {
          return (
            <div className="grid gap-4">
              <h1 className="text-[1.75rem] leading-tight font-semibold">{t('patient.notFoundTitle')}</h1>
              <p className="text-base">{t('patient.notFound')}</p>
              <GuardedLink to="/patients" viewTransition className="text-base text-primary underline">
                {t('patient.backToList')}
              </GuardedLink>
            </div>
          )
        }
        const hasRecordedGlucose = row.has_recorded_glucose ?? row.source === 'synthetic'
        const isLocal = row.source === 'local'
        const visibleTabs = TABS.filter(
          (tab) => tab.key !== 'monitor' || (hasRecordedGlucose && !isResearchMode),
        )
        return (
          <div className="grid gap-8">
            <div className="grid gap-3">
              <GuardedLink
                to="/patients"
                className="inline-flex w-fit items-center gap-1 text-base text-primary underline-offset-4 hover:underline"
              >
                <ArrowLeft aria-hidden className="size-4" />
                {t('patient.backToList')}
              </GuardedLink>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <h1 className="text-4xl leading-[1.08] font-semibold tracking-[-0.022em] md:text-5xl">
                    {t('patient.nameAndAge', { name: patientName(row), age: row.age })}
                  </h1>
                  <p className="text-lg text-muted-foreground">
                    {t('patient.fastOn', {
                      fast: fastName(row.template_id, row.fast),
                      date: formatDate(row.fast_date, i18n.language),
                    })}
                  </p>
                </div>
                {isLocal && (
                  <div className="flex flex-wrap gap-2">
                    <GuardedLink
                      to={`/patients/${id}/edit`}
                      className={cn(buttonVariants({ variant: 'outline' }), 'text-base')}
                    >
                      <Pencil aria-hidden />
                      {t('patient.editButton')}
                    </GuardedLink>
                    <DeletePatientDialog patientId={id} patientName={patientName(row)} />
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SourceBadge source={row.source} />
                <IdfDarBadge category={row.idf_dar_category} total={row.idf_dar_total} />
                <PlanStatusBadge status={row.plan_status} />
                {row.dehydration_caution && <DehydrationBadge />}
              </div>
            </div>
            <nav
              aria-label={t('patient.screens')}
              className="flex w-fit flex-wrap gap-1 rounded-2xl bg-black/[0.04] p-1 lg:rounded-full"
            >
              {visibleTabs.map((tab) => (
                <GuardedNavLink
                  key={tab.key}
                  to={tab.path ? `/patients/${id}/${tab.path}` : `/patients/${id}`}
                  end
                  viewTransition
                  className={tabClass}
                >
                  {({ isActive }) => (
                    <>
                      {/* The black pill is its own element, so the view transition can slide it
                          from the old tab to the new one while the labels stay in place. */}
                      {isActive && (
                        <span
                          aria-hidden
                          className="patient-tab-pill absolute inset-0 -z-10 rounded-full bg-foreground"
                        />
                      )}
                      {t(`screens.${tab.key}`)}
                    </>
                  )}
                </GuardedNavLink>
              ))}
            </nav>
            <Outlet />
          </div>
        )
      }}
    </QueryState>
  )
}
