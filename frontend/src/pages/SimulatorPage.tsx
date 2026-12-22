import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  CircleAlert,
  CircleCheck,
  Copy,
  FlaskConical,
  Info,
  LoaderCircle,
  RotateCcw,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  ApiError,
  approvePlan,
  comparePlans,
  fetchDefaultPlan,
  fetchPatient,
  fetchSavedPlans,
  planFromTemplate,
  savePlan,
} from '@/api/client'
import type { FastTemplate, FastingPlan, PatientDetail, PlanOptions } from '@/api/types'
import { LearnMore, Lede } from '@/components/LearnMore'
import { LoadError, Loading } from '@/components/QueryState'
import { ApproveDialog } from '@/components/simulator/ApproveDialog'
import {
  comparisonSummary,
  differsOnlyInSulfonylureaDose,
  formatEventTime,
  hasSulfonylureaChange,
  isFastingDoseWithoutMeal,
  type PlanKey,
  planProblems,
  planSpansMultipleDays,
  samePlanContent,
  sharedScale,
} from '@/components/simulator/plan'
import { PlanForm } from '@/components/simulator/PlanForm'
import {
  BothPlansChart,
  ComparisonTable,
  PlanCautions,
  PlanChanges,
  PlanDay,
  PlanKeyLine,
  RESULT_CARD,
} from '@/components/simulator/PlanResults'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { WrappingSelect } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { doctorNameWithTitle, formatDate } from '@/lib/format'
import { useChanceText, useIsResearchMode, usePlanOptions, useTemplates } from '@/lib/hooks'
import { showToast } from '@/lib/toast'
import { GuardedLink, useUnsavedChangesGuard } from '@/lib/unsavedChanges'
import { cn } from '@/lib/utils'

type Plans = Record<PlanKey, FastingPlan>

const PLAN_IDS: Record<PlanKey, string> = { plan_a: 'plan-a', plan_b: 'plan-b' }
const KEYS: PlanKey[] = ['plan_a', 'plan_b']

/** The plan without its status and approval, to check whether the doctor changed it. */
function content(plan: FastingPlan): string {
  const {
    status: _status,
    approved_by: _by,
    approved_on: _on,
    approved_contact: _contact,
    ...rest
  } = plan
  return JSON.stringify(rest)
}

function asDraft(plan: FastingPlan): FastingPlan {
  return { ...plan, status: 'draft', approved_by: null, approved_on: null, approved_contact: null }
}

function Workspace({
  patientId,
  patient,
  usualPlan,
  initial,
  options,
  templates,
}: {
  patientId: string
  patient?: PatientDetail
  usualPlan: FastingPlan
  initial: Plans
  options: PlanOptions
  templates: FastTemplate[]
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const fastId = useId()
  const queryClient = useQueryClient()
  const chanceText = useChanceText()
  const isResearchMode = useIsResearchMode()
  const [plans, setPlans] = useState<Plans>(initial)
  const [lastSaved, setLastSaved] = useState<Plans>(initial)
  const [active, setActive] = useState<PlanKey>('plan_a')
  const [tested, setTested] = useState<Plans | null>(null)
  const [approving, setApproving] = useState<PlanKey | null>(null)
  // Only the plan that the doctor has just approved plays the approval animation, not a plan
  // that was approved before the screen opened.
  const [justApproved, setJustApproved] = useState<PlanKey | null>(null)
  const [resultsReady, setResultsReady] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [pendingTemplate, setPendingTemplate] = useState<{ templateId: string; date: string } | null>(
    null,
  )
  const resultsHeadingRef = useRef<HTMLHeadingElement>(null)
  const planTabsRef = useRef<HTMLDivElement>(null)
  const lastSaveRequested = useRef(false)

  const compare = useMutation({
    mutationFn: (snapshot: Plans) => comparePlans(patientId, snapshot.plan_a, snapshot.plan_b),
  })
  const template = useMutation({
    mutationFn: ({ templateId, date }: { templateId: string; date: string }) =>
      planFromTemplate(patientId, templateId, date),
  })
  const approve = useMutation({
    mutationFn: ({
      key,
      plan,
      doctor,
      contact,
    }: {
      key: PlanKey
      plan: FastingPlan
      doctor: string
      contact: string
    }) => approvePlan(patientId, PLAN_IDS[key], plan, doctor, contact),
  })

  const refreshLists = () => {
    void queryClient.invalidateQueries({ queryKey: ['patients'] })
    void queryClient.invalidateQueries({ queryKey: ['saved-plans', patientId] })
  }

  const savePlansDraft = (snapshot: Plans) => {
    setSaveError(false)
    // The doctor's tested plans are saved as drafts, so the patient list shows "Draft".
    void Promise.all(KEYS.map((k) => savePlan(patientId, PLAN_IDS[k], snapshot[k]))).then(
      () => {
        setLastSaved(snapshot)
        refreshLists()
      },
      () => {
        setSaveError(true)
      },
    )
  }

  const run = (save: boolean) => {
    lastSaveRequested.current = save
    setSaveError(false)
    setResultsReady(false)
    const snapshot = plans
    compare.mutate(snapshot, {
      onSuccess: () => {
        setTested(snapshot)
        if (save) {
          setResultsReady(true)
          window.setTimeout(() => {
            resultsHeadingRef.current?.focus()
            resultsHeadingRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
          }, 0)
          savePlansDraft(snapshot)
        }
      },
    })
  }

  // The usual plan and the saved plans are simulated once when the screen opens. This first
  // run does not save anything.
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    run(false)
    // The first run uses the plans as they are when the screen opens, so it runs only once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const hasUnsavedChanges = KEYS.some((k) => content(plans[k]) !== content(lastSaved[k]))

  useUnsavedChangesGuard(hasUnsavedChanges)

  useEffect(() => {
    if (!hasUnsavedChanges) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasUnsavedChanges])

  const update = (key: PlanKey, plan: FastingPlan) => {
    setResultsReady(false)
    setPlans((current) => ({ ...current, [key]: asDraft(plan) }))
  }

  const confirmTemplateChange = () => {
    if (!pendingTemplate) return
    template.mutate(pendingTemplate, {
      onSuccess: (rebuilt) => {
        setResultsReady(false)
        setPlans((current) => ({
          plan_a: asDraft({ ...rebuilt, plan_name: current.plan_a.plan_name }),
          plan_b: asDraft({ ...rebuilt, plan_name: current.plan_b.plan_name }),
        }))
        setPendingTemplate(null)
      },
    })
  }

  const problemsByPlan: Record<PlanKey, string[]> = {
    plan_a: planProblems(plans.plan_a, options),
    plan_b: planProblems(plans.plan_b, options),
  }
  const errorPlans = KEYS.filter((k) => problemsByPlan[k].length > 0)
  const sulfonylureaOnly = differsOnlyInSulfonylureaDose(plans.plan_a, plans.plan_b, options)
  const planBIdentical = samePlanContent(plans.plan_a, plans.plan_b)
  const stale =
    tested !== null && KEYS.some((k) => content(tested[k]) !== content(plans[k]))
  const result = compare.isError ? undefined : compare.data
  const scale = result ? sharedScale(result) : null
  const sulfonylureaChangedInResult = Boolean(
    result &&
      (hasSulfonylureaChange(result.plan_a.plan, usualPlan, options) ||
        hasSulfonylureaChange(result.plan_b.plan, usualPlan, options)),
  )
  const sulfonylureaChangedInPlans =
    hasSulfonylureaChange(plans.plan_a, usualPlan, options) ||
    hasSulfonylureaChange(plans.plan_b, usualPlan, options)
  const templateName = (item: FastTemplate) => (language === 'hi' ? item.name_hi : item.name)
  const fastShortName = (templateId: string) => {
    const item = templates.find((entry) => entry.id === templateId)
    if (!item) return templateId
    return language === 'hi' ? item.name_hi.split(':')[0] : item.short_name
  }
  const medicineDisplayName = (name: string) => {
    const med = options.medicines.find((m) => m.name === name)
    if (!med) return name
    return language === 'hi' ? med.display_name_hi : med.display_name
  }
  const patientSummary = patient
    ? t('patient.nameAndAge', {
        name: language === 'hi' ? patient.name_hi || patient.name : patient.name,
        age: patient.age,
      })
    : patientId

  const onApprove = async (key: PlanKey, doctor: string, contact: string) => {
    if (!tested) return
    setApproving(key)
    try {
      const answer = await approve.mutateAsync({ key, plan: tested[key], doctor, contact })
      // Only one plan can be approved, so the other plan goes back to a draft.
      setPlans((current) => {
        const other: PlanKey = key === 'plan_a' ? 'plan_b' : 'plan_a'
        const updated = { ...current, [key]: answer.plan, [other]: asDraft(current[other]) }
        setLastSaved(updated)
        return updated
      })
      setJustApproved(key)
      showToast(t('approve.doneToast', { plan: t(`simulator.tab.${key}`) }))
      refreshLists()
    } finally {
      setApproving(null)
    }
  }

  const approvalStatus = (key: PlanKey) => {
    const plan = plans[key]
    if (plan.status === 'approved' && plan.approved_by) {
      return (
        <div className="grid justify-items-start gap-3">
          <p
            className={cn(
              'inline-flex items-start gap-1.5 text-base font-medium text-emerald-800',
              justApproved === key && 'motion-sharpen-slow',
            )}
          >
            <CircleCheck
              aria-hidden
              className={cn('mt-1 size-4 shrink-0', justApproved === key && 'motion-draw-icon')}
            />
            {t('approve.approvedText', {
              name: doctorNameWithTitle(plan.approved_by, language),
              date: plan.approved_on ? formatDate(plan.approved_on, language) : '',
            })}
          </p>
          <GuardedLink
            to={`/patients/${patientId}/plan`}
            className={cn(buttonVariants({ variant: 'outline' }), 'text-base')}
          >
            {t('patients.printPlan')}
            <ArrowRight aria-hidden />
          </GuardedLink>
        </div>
      )
    }
    if (isResearchMode) return null
    if (key === 'plan_b' && planBIdentical) {
      return <p className="text-base text-muted-foreground">{t('approve.planBSameAsA')}</p>
    }
    const sim = result?.[key]
    const idfDar = sim?.idf_dar
    const idfDarSummary = idfDar
      ? t('idfDar.categoryPoints', {
          category: t(`idfDar.category.${idfDar.category}`),
          count: idfDar.total,
        })
      : undefined
    const chanceOfLowSummary = sim ? chanceText(sim.summary.chance_of_low_during_fast) : undefined
    const fastSummary = t('patient.fastOn', {
      fast: fastShortName(plan.template_id),
      date: formatDate(plan.date, language),
    })
    const cautions: string[] = []
    if (sim?.dehydration_caution) cautions.push(t('patients.dehydration'))
    if (hasSulfonylureaChange(plan, usualPlan, options)) {
      cautions.push(t('results.sulfonylureaChangedAlert'))
    }
    const multiDay = planSpansMultipleDays(plan.date, [
      plan.fast_start,
      plan.fast_end,
      ...plan.meals.map((m) => m.time),
      ...plan.medicines.map((m) => m.time),
      ...plan.activities.flatMap((a) => [a.start, a.end]),
    ])
    for (const dose of plan.medicines) {
      if (isFastingDoseWithoutMeal(dose, plan, options)) {
        cautions.push(
          t('results.fastingDoseCaution', {
            medicine: medicineDisplayName(dose.name),
            time: formatEventTime(dose.time, plan.date, multiDay, language, t, 'sentence'),
          }),
        )
      }
    }
    return (
      <ApproveDialog
        planName={plans[key].plan_name}
        patientSummary={patientSummary}
        fastSummary={fastSummary}
        idfDarSummary={idfDarSummary}
        chanceOfLowSummary={chanceOfLowSummary}
        cautions={cautions}
        disabled={!tested || stale || compare.isPending || compare.isError}
        busy={approving === key}
        error={approve.isError && approve.variables?.key === key ? approve.error.message : null}
        onApprove={(doctor, contact) => onApprove(key, doctor, contact)}
      />
    )
  }

  const errorMessage =
    errorPlans.length === 1
      ? t('simulator.fixProblemsOne', { plan: t(`simulator.tab.${errorPlans[0]}`) })
      : errorPlans.length === 2
        ? t('simulator.fixProblemsBoth', {
            planA: t('simulator.tab.plan_a'),
            planB: t('simulator.tab.plan_b'),
          })
        : null

  const showApprovalSection =
    !isResearchMode || KEYS.some((key) => plans[key].status === 'approved')

  const openPlanB = () => {
    setActive('plan_b')
    planTabsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    planTabsRef.current?.querySelector<HTMLElement>('[role="tab"]:last-of-type')?.focus()
  }

  const summary = result ? comparisonSummary(result, t, language, chanceText) : null
  const isReady = resultsReady && !stale && !compare.isPending && !compare.isError

  // Two columns start at 1024 px, so that a 1280 px projector at 110% zoom still shows the
  // results beside the form instead of far below it.
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(22rem,26rem)_minmax(0,1fr)]">
      <section
        aria-label={t('simulator.fastTitle')}
        className="grid gap-x-6 gap-y-3 rounded-2xl bg-card p-4 text-base ring-1 ring-border sm:p-5 md:grid-cols-2 lg:col-span-full"
      >
        <div className="grid content-start gap-1">
          <Label htmlFor={`${fastId}-template`} className="text-base">
            {t('form.template')}
          </Label>
          <WrappingSelect
            id={`${fastId}-template`}
            value={plans.plan_a.template_id}
            disabled={template.isPending}
            onValueChange={(templateId) => {
              if (templateId !== plans.plan_a.template_id) {
                setPendingTemplate({ templateId, date: plans.plan_a.date })
              }
            }}
            options={templates.map((item) => ({
              value: item.id,
              label: templateName(item),
            }))}
          />
        </div>
        <div className="grid content-start gap-1">
          <Label htmlFor={`${fastId}-date`} className="text-base">
            {t('form.date')}
          </Label>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Input
              id={`${fastId}-date`}
              type="date"
              className="w-48 text-base md:text-base"
              value={plans.plan_a.date}
              disabled={template.isPending}
              onChange={(e) => {
                const nextDate = e.target.value
                if (nextDate && nextDate !== plans.plan_a.date) {
                  setPendingTemplate({ templateId: plans.plan_a.template_id, date: nextDate })
                }
              }}
            />
            <p className="text-muted-foreground">
              {t('form.dateEcho', { date: formatDate(plans.plan_a.date, language) })}
            </p>
          </div>
        </div>
        <p className="text-muted-foreground md:col-span-2">{t('form.templateNote')}</p>
        {template.isError && (
          <p role="alert" className="text-destructive md:col-span-2">
            {template.error.message}
          </p>
        )}
      </section>

      <div className="grid gap-4">
        <section className="grid gap-5 rounded-2xl bg-card p-4 ring-1 ring-border">
          <div className="grid gap-1">
            <h2 className="text-xl font-semibold">{t('simulator.formTitle')}</h2>
            <Lede text={t('simulator.formIntro')} />
          </div>
          <Tabs value={active} onValueChange={(v) => setActive(v as PlanKey)}>
            <TabsList ref={planTabsRef} className="w-full">
              {KEYS.map((key) => (
                <TabsTrigger key={key} value={key} className="text-base">
                  <PlanKeyLine plan={key} />
                  {t(`simulator.tab.${key}`)}
                  {problemsByPlan[key].length > 0 && (
                    <>
                      <CircleAlert aria-hidden className="size-4 text-destructive" />
                      <span className="sr-only">
                        {' '}
                        {t('simulator.tabHasErrors', { plan: t(`simulator.tab.${key}`) })}
                      </span>
                    </>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
            {KEYS.map((key) => (
              <TabsContent
                key={key}
                value={key}
                className="mt-4 grid gap-6 rounded-xl focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-4"
              >
                <PlanForm
                  plan={plans[key]}
                  onChange={(plan) => update(key, plan)}
                  options={options}
                  comparedWith={key === 'plan_b' ? plans.plan_a : undefined}
                />
                <div className="flex flex-wrap gap-2 border-t pt-4">
                  <Button
                    variant="outline"
                    className="text-base"
                    onClick={() =>
                      update(key, {
                        ...usualPlan,
                        plan_name: key === 'plan_a' ? usualPlan.plan_name : plans[key].plan_name,
                      })
                    }
                  >
                    <RotateCcw aria-hidden />
                    {t('simulator.reset')}
                  </Button>
                  {key === 'plan_b' && (
                    <Button
                      variant="outline"
                      className="text-base"
                      onClick={() =>
                        update('plan_b', { ...plans.plan_a, plan_name: plans.plan_b.plan_name })
                      }
                    >
                      <Copy aria-hidden />
                      {t('simulator.copyA')}
                    </Button>
                  )}
                </div>
              </TabsContent>
            ))}
          </Tabs>
        </section>

        {/* The test button stays on the screen while the doctor edits a long plan. On phones it
            lies above the navigation bar. */}
        <div className="sticky bottom-[calc(var(--tab-bar-height)+0.75rem)] z-20 grid gap-2 rounded-2xl bg-card p-3 text-base shadow-[0_10px_32px_rgba(16,39,43,0.2)] ring-1 ring-border">
          <Button
            size="lg"
            className="w-full text-base"
            disabled={compare.isPending || errorPlans.length > 0 || sulfonylureaOnly}
            onClick={() => run(true)}
          >
            {compare.isPending ? (
              <LoaderCircle aria-hidden className="animate-spin" />
            ) : (
              <FlaskConical aria-hidden />
            )}
            {t('simulator.run')}
          </Button>
          {errorMessage && (
            <p role="alert" className="text-destructive">
              {errorMessage}
            </p>
          )}
          {!errorMessage && sulfonylureaOnly && (
            <p role="alert" className="text-destructive">
              {t('form.sulfonylureaNote')}
            </p>
          )}
          {/* The button is disabled while the test runs, so the reason is stated beside it. */}
          {compare.isPending && (
            <p className="text-muted-foreground">{t('simulator.running')}</p>
          )}
          {compare.isError && (
            <p role="alert" className="text-destructive">
              {t('simulator.compareErrorInline', {
                message:
                  compare.error instanceof Error ? compare.error.message : t('common.errorBody'),
              })}
            </p>
          )}
          {isReady && (
            <p role="status" className="font-medium text-emerald-800">
              {t('simulator.resultsReady')}
            </p>
          )}
        </div>
      </div>

      <Dialog
        open={pendingTemplate !== null}
        onOpenChange={(open) => {
          if (!open) setPendingTemplate(null)
        }}
      >
        <DialogContent showCloseButton={false} className="text-base">
          <DialogHeader>
            <DialogTitle className="text-xl">{t('simulator.confirmTemplateTitle')}</DialogTitle>
            <DialogDescription className="text-base">
              {t('simulator.confirmTemplateBody')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="text-base"
              onClick={() => setPendingTemplate(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              className="text-base"
              disabled={template.isPending}
              onClick={confirmTemplateChange}
            >
              {template.isPending && <LoaderCircle aria-hidden className="animate-spin" />}
              {t('simulator.confirmTemplateAction')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="grid min-w-0 gap-5" aria-live="polite" aria-busy={compare.isPending}>
        <h2 ref={resultsHeadingRef} tabIndex={-1} className="text-xl font-semibold outline-none">
          {t('simulator.resultsTitle')}
        </h2>
        {compare.isPending && <Loading text={t('simulator.running')} />}
        {isReady && (
          <p role="status" className="text-base font-medium text-emerald-800">
            {t('simulator.resultsReady')}
          </p>
        )}
        {compare.isError && (
          <Alert variant="destructive" className="my-4">
            <CircleAlert aria-hidden />
            <AlertTitle className="text-base">{t('simulator.compareErrorTitle')}</AlertTitle>
            <AlertDescription className="text-base">
              <p>
                {compare.error instanceof Error ? compare.error.message : t('common.errorBody')}
              </p>
              {!(compare.error instanceof ApiError) && (
                <Button
                  variant="outline"
                  className="mt-2"
                  onClick={() => run(lastSaveRequested.current)}
                >
                  {t('common.retry')}
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}
        {saveError && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden />
            <AlertDescription className="text-base">
              <p>{t('simulator.saveError')}</p>
              {tested && (
                <Button
                  variant="outline"
                  className="mt-2"
                  onClick={() => savePlansDraft(tested)}
                >
                  {t('common.retry')}
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}
        {planBIdentical && !compare.isPending && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-primary-soft p-4 text-base">
            <p role="status" className="flex min-w-60 flex-1 items-start gap-2">
              <Info aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
              {t('simulator.planBIdentical')}
            </p>
            {active !== 'plan_b' && (
              <Button variant="outline" className="text-base" onClick={openPlanB}>
                {t('simulator.openPlanB')}
              </Button>
            )}
          </div>
        )}
        {stale && !compare.isPending && (
          <p
            role="status"
            className="motion-enter-drop flex items-start gap-2 rounded-2xl bg-amber-50 p-4 text-base ring-1 ring-amber-400 text-amber-950"
          >
            <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
            {t('simulator.stale')}
          </p>
        )}
        {result && scale && (
          <div
            className={cn(
              'grid gap-5 transition-opacity duration-150',
              compare.isPending && 'opacity-50 delay-200',
            )}
          >
            {/* A new key after each test replays the short focus animation on the new values. */}
            <section key={compare.submittedAt} className={cn(RESULT_CARD, 'motion-sharpen')}>
              {summary && (
                <div className="grid gap-2">
                  <p className="text-xl leading-snug font-semibold">{summary.lowest}</p>
                  {summary.high && <p className="text-base">{summary.high}</p>}
                  {summary.tradeOff && (
                    <p className="border-l-4 border-primary pl-3 text-base font-medium">
                      {summary.tradeOff}
                    </p>
                  )}
                </div>
              )}
              <ComparisonTable comparison={result} />
            </section>
            <PlanCautions
              comparison={result}
              options={options}
              sulfonylureaChanged={sulfonylureaChangedInResult}
            />
            <PlanChanges comparison={result} options={options} />
            <BothPlansChart
              comparison={result}
              yMax={scale.yMax}
              start={scale.start}
              end={scale.end}
            />
            <div className="grid gap-2 text-base text-muted-foreground">
              <p>{t('simulator.explainBand')}</p>
              <LearnMore>
                <p>{t('simulator.explainAverage')}</p>
                <p>{t('simulator.explainChance')}</p>
                {result.plan_a.plan.fast_type !== 'ramadan' && <p>{t('idfDar.otherFasts')}</p>}
              </LearnMore>
            </div>
          </div>
        )}
      </div>

      {/* The two days and the approval use the full width, because they are read side by side. */}
      {result && scale && (
        <div
          className={cn(
            'grid min-w-0 gap-6 transition-opacity duration-150 lg:col-span-full',
            compare.isPending && 'opacity-50 delay-200',
          )}
        >
          <div className="grid gap-4 lg:grid-cols-2">
            <h2 className="col-span-full text-xl font-semibold">{t('results.daysTitle')}</h2>
            {KEYS.map((key) => (
              <PlanDay
                key={key}
                planKey={key}
                simulation={result[key]}
                yMax={scale.yMax}
                start={scale.start}
                end={scale.end}
                options={options}
              />
            ))}
          </div>
          {showApprovalSection && (
            <section
              aria-label={t('approve.sectionTitle')}
              className={RESULT_CARD}
            >
              <h2 className="text-xl font-semibold">{t('approve.sectionTitle')}</h2>
              {stale && !isResearchMode && (
                <p className="text-base text-amber-950">{t('approve.staleDisabled')}</p>
              )}
              {sulfonylureaChangedInPlans && (
                <Alert role="note" className="border-amber-400 bg-amber-50 text-amber-950">
                  <TriangleAlert aria-hidden />
                  <AlertDescription className="text-base text-amber-950">
                    {t('results.sulfonylureaChangedAlert')}
                  </AlertDescription>
                </Alert>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                {KEYS.map((key) => (
                  <div
                    key={key}
                    className={cn(
                      'flex flex-col items-start justify-between gap-4 rounded-xl bg-parchment p-4',
                      plans[key].status === 'approved' && 'bg-emerald-50 ring-1 ring-emerald-400',
                    )}
                  >
                    <p className="flex items-center gap-2 text-base font-semibold">
                      <PlanKeyLine plan={key} />
                      {plans[key].plan_name}
                    </p>
                    {approvalStatus(key)}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}

/** Screen 3: the doctor tests and compares two fasting plans before the fast. */
export function SimulatorPage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const usual = useQuery({ queryKey: ['default-plan', id], queryFn: () => fetchDefaultPlan(id) })
  const saved = useQuery({
    queryKey: ['saved-plans', id],
    queryFn: () => fetchSavedPlans(id),
    staleTime: Infinity,
  })
  const patient = useQuery({
    queryKey: ['patient', id],
    queryFn: () => fetchPatient(id),
    retry: false,
  })
  const options = usePlanOptions()
  const templates = useTemplates()
  const queries = [usual, saved, options, templates]
  const failed = queries.find((q) => q.isError)
  if (failed) return <LoadError error={failed.error} onRetry={() => void failed.refetch()} />
  if (!usual.data || !saved.data || !options.data || !templates.data) return <Loading />

  const planB = saved.data.plans['plan-b'] ?? {
    ...usual.data,
    plan_name: t('simulator.planBName'),
  }
  return (
    <Workspace
      key={id}
      patientId={id}
      patient={patient.data}
      usualPlan={usual.data}
      initial={{ plan_a: saved.data.plans['plan-a'] ?? usual.data, plan_b: planB }}
      options={options.data}
      templates={templates.data}
    />
  )
}
