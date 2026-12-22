import { useQuery } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, Copy, ExternalLink, FileCheck2, Printer } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { documentUrl, fetchPatient, fetchPlanMessage, fetchSavedPlans } from '@/api/client'
import { EmptyNotice } from '@/components/EmptyNotice'
import { LoadError, Loading } from '@/components/QueryState'
import { Lede } from '@/components/LearnMore'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { doctorNameWithTitle, formatDate } from '@/lib/format'
import { useIsResearchMode } from '@/lib/hooks'
import { showToast } from '@/lib/toast'
import { cn } from '@/lib/utils'

type DocumentLanguage = 'en' | 'hi'

/** Screen 5: the printable patient fasting plan in English or Hindi (FR-E1 to FR-E5). */
export function PlanPage() {
  const { id = '' } = useParams()
  const { t, i18n } = useTranslation()
  const isResearchMode = useIsResearchMode()
  const frame = useRef<HTMLIFrameElement>(null)
  const planResizeWatcher = useRef<ResizeObserver | null>(null)
  const languageLabelId = useId()
  const [height, setHeight] = useState(1100)
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)
  const [errorSrc, setErrorSrc] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const saved = useQuery({ queryKey: ['saved-plans', id], queryFn: () => fetchSavedPlans(id) })
  const patient = useQuery({ queryKey: ['patient', id], queryFn: () => fetchPatient(id) })
  const [searchParams] = useSearchParams()
  // A link such as "?lang=hi" opens the plan in that language.
  const [chosen, setChosen] = useState<DocumentLanguage | null>(() => {
    const asked = searchParams.get('lang')
    return asked === 'en' || asked === 'hi' ? asked : null
  })
  const approved = saved.data
    ? Object.entries(saved.data.plans).find(([, plan]) => plan.status === 'approved')
    : undefined
  const preferredLanguage: DocumentLanguage | null =
    patient.data?.language === 'en' || patient.data?.language === 'hi'
      ? patient.data.language
      : null
  const dashboardLanguage: DocumentLanguage = i18n.language === 'hi' ? 'hi' : 'en'
  const language: DocumentLanguage = chosen ?? preferredLanguage ?? dashboardLanguage
  const src = approved ? documentUrl(id, approved[0], language) : null
  const message = useQuery({
    queryKey: ['plan-message', id, approved?.[0], language],
    queryFn: () => fetchPlanMessage(id, approved![0], language),
    enabled: approved !== undefined && !isResearchMode && !(chosen === null && patient.isPending),
  })

  useEffect(() => () => planResizeWatcher.current?.disconnect(), [])

  useEffect(() => {
    if (!src) return
    if (loadedSrc === src || errorSrc === src) return
    const timer = window.setTimeout(() => {
      setErrorSrc(src)
    }, 15_000)

    if (isResearchMode) {
      return () => {
        window.clearTimeout(timer)
      }
    }

    const controller = new AbortController()
    void fetch(src, { signal: controller.signal }).then(
      (res) => {
        if (!res.ok) setErrorSrc(src)
      },
      (err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        setErrorSrc(src)
      },
    )

    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [src, attempt, loadedSrc, errorSrc, isResearchMode])

  if (saved.isError) return <LoadError error={saved.error} onRetry={() => void saved.refetch()} />
  if (saved.isPending || (chosen === null && patient.isPending)) return <Loading />

  if (!approved || !src) {
    return (
      <EmptyNotice
        icon={FileCheck2}
        title={t('planScreen.notApprovedTitle')}
        body={t('planScreen.notApproved')}
        linkTo={`/patients/${id}/simulator`}
        linkLabel={t('planScreen.goToSimulator')}
      />
    )
  }

  const [, plan] = approved
  const hasError = errorSrc === src
  const labels: Record<DocumentLanguage, string> = {
    en: t('app.languageEnglish'),
    hi: t('app.languageHindi'),
  }
  const retryDocument = () => {
    setErrorSrc(null)
    setLoadedSrc(null)
    setAttempt((a) => a + 1)
  }

  const copyMessage = (text: string) => {
    // The clipboard is missing when the dashboard is opened over an insecure connection.
    const copied = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('No clipboard'))
    void copied.then(
      () => showToast(t('planScreen.messageCopied')),
      () => showToast(t('planScreen.copyFailed')),
    )
  }

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h2 className="text-2xl font-semibold">{t('planScreen.title')}</h2>
        <Lede text={t('planScreen.intro')} className="max-w-[70ch]" />
      </div>

      {/* The actions come before the preview in the page, so that a phone shows them first. On a
          wide screen they stay beside the preview. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[auto_1fr]">
        <div className="grid gap-5 rounded-2xl bg-card p-5 text-base ring-1 ring-border lg:col-start-2">
          <p className="flex items-start gap-2 font-medium text-emerald-800">
            <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0" />
            {t('planScreen.approvedPlan', {
              plan: plan.plan_name,
              name: doctorNameWithTitle(plan.approved_by ?? '', i18n.language),
              date: plan.approved_on ? formatDate(plan.approved_on, i18n.language) : '',
            })}
          </p>
          <div className="grid gap-2">
            <span id={languageLabelId} className="font-medium">
              {t('planScreen.language')}
            </span>
            <div
              role="group"
              aria-labelledby={languageLabelId}
              className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1"
            >
              {(['en', 'hi'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  lang={lang}
                  aria-pressed={language === lang}
                  className={cn(
                    'h-10 rounded-lg px-3 font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring max-md:h-11',
                    language === lang
                      ? 'bg-card shadow-sm ring-1 ring-border'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  onClick={() => {
                    setErrorSrc(null)
                    setChosen(lang)
                  }}
                >
                  {labels[lang]}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-2">
            <Button
              size="lg"
              className="text-base"
              disabled={loadedSrc !== src || hasError}
              onClick={() => frame.current?.contentWindow?.print()}
            >
              <Printer aria-hidden />
              {t('planScreen.print')}
            </Button>
            <a
              href={src}
              target="_blank"
              rel="noreferrer"
              className={cn(buttonVariants({ variant: 'outline' }), 'text-base')}
            >
              <ExternalLink aria-hidden />
              {t('planScreen.openNewTab')}
            </a>
          </div>
        </div>

        <div className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          {hasError ? (
            <Alert variant="destructive">
              <CircleAlert aria-hidden />
              <AlertDescription className="text-base">
                <p>{t('planScreen.loadError')}</p>
                <Button variant="outline" className="mt-2" onClick={retryDocument}>
                  {t('common.retry')}
                </Button>
              </AlertDescription>
            </Alert>
          ) : (
            // The grey tray and the A4-wide white sheet show the doctor exactly what will print.
            <div className="rounded-2xl bg-[#d9dfe0] px-2 pt-3 pb-4 sm:px-6 sm:pt-4 sm:pb-8">
              <p className="mb-2 text-center text-base text-foreground/80 sm:mb-3">
                {t('planScreen.previewCaption')}
              </p>
              <div className="mx-auto max-w-[794px] overflow-hidden rounded-xs bg-white shadow-[0_1px_3px_rgba(0,0,0,0.14),0_10px_30px_rgba(0,0,0,0.08)] sm:p-6">
                {loadedSrc !== src && (
                  <div className="border-b bg-parchment px-4">
                    <Loading text={t('planScreen.loadingPlan', { language: labels[language] })} />
                  </div>
                )}
                <iframe
                  key={`${src}-${attempt}`}
                  ref={frame}
                  src={src}
                  title={t('planScreen.frameTitle', { language: labels[language] })}
                  className={cn(
                    'block w-full transition-opacity duration-150 ease-out-strong',
                    loadedSrc !== src && 'opacity-50',
                  )}
                  style={{ height }}
                  onLoad={() => {
                    const doc = frame.current?.contentDocument
                    if (
                      doc?.contentType === 'application/json' ||
                      /^\s*\{"detail"\s*:/.test(doc?.body?.textContent ?? '')
                    ) {
                      setErrorSrc(src)
                      return
                    }
                    const body = doc?.body
                    if (body) {
                      const fitFrameToPlan = () => setHeight(body.scrollHeight + 32)
                      fitFrameToPlan()
                      // The plan grows after it loads when its fonts arrive or the screen becomes
                      // narrower, so the frame follows it instead of cutting the plan off.
                      planResizeWatcher.current?.disconnect()
                      planResizeWatcher.current = new ResizeObserver(fitFrameToPlan)
                      planResizeWatcher.current.observe(body)
                    }
                    setLoadedSrc(src)
                  }}
                  onError={() => setErrorSrc(src)}
                />
              </div>
            </div>
          )}
        </div>

        {!isResearchMode && (
          <section className="grid gap-4 rounded-2xl bg-card p-5 text-base ring-1 ring-border lg:col-start-2">
            <div className="grid gap-1">
              <h3 className="text-lg leading-snug font-semibold">{t('planScreen.messageTitle')}</h3>
              <p className="text-muted-foreground">{t('planScreen.messageDescription')}</p>
            </div>
            {message.isPending ? (
              <Loading />
            ) : message.isError ? (
              <LoadError error={message.error} />
            ) : (
              <>
                <p
                  lang={language}
                  className="rounded-2xl rounded-bl-sm bg-primary-soft px-4 py-3 break-words whitespace-pre-line"
                >
                  {message.data}
                </p>
                <Button
                  variant="outline"
                  className="w-fit text-base"
                  onClick={() => copyMessage(message.data)}
                >
                  <Copy aria-hidden />
                  {t('planScreen.copyMessage')}
                </Button>
              </>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
