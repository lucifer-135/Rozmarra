import { useQuery } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, ExternalLink, MessageSquareText, Printer } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { documentUrl, fetchPatient, fetchPlanMessage, fetchSavedPlans } from '@/api/client'
import { LoadError, Loading } from '@/components/QueryState'
import { Lede } from '@/components/LearnMore'
import { Section } from '@/components/Section'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { doctorNameWithTitle, formatDate } from '@/lib/format'
import { useIsResearchMode } from '@/lib/hooks'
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
      <div className="grid max-w-3xl gap-3 rounded-[18px] bg-card p-8 ring-1 ring-black/[0.06]">
        <h2 className="text-2xl font-semibold">{t('planScreen.notApprovedTitle')}</h2>
        <p className="text-base">{t('planScreen.notApproved')}</p>
        <Link
          to={`/patients/${id}/simulator`}
          className="w-fit text-base font-medium text-primary underline-offset-4 hover:underline"
        >
          {t('planScreen.goToSimulator')}
        </Link>
      </div>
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

  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        <h2 className="text-3xl font-semibold">{t('planScreen.title')}</h2>
        <Lede text={t('planScreen.intro')} className="max-w-[70ch]" />
        <p className="inline-flex items-center gap-2 text-base font-medium text-emerald-800">
          <CircleCheck aria-hidden className="size-5" />
          {t('planScreen.approvedPlan', {
            plan: plan.plan_name,
            name: doctorNameWithTitle(plan.approved_by ?? '', i18n.language),
            date: plan.approved_on ? formatDate(plan.approved_on, i18n.language) : '',
          })}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <span id={languageLabelId} className="text-base font-medium">
          {t('planScreen.language')}
        </span>
        <div role="group" aria-labelledby={languageLabelId} className="flex gap-2">
          {(['en', 'hi'] as const).map((lang) => (
            <Button
              key={lang}
              lang={lang}
              variant={language === lang ? 'default' : 'outline'}
              aria-pressed={language === lang}
              className="text-base"
              onClick={() => {
                setErrorSrc(null)
                setChosen(lang)
              }}
            >
              {labels[lang]}
            </Button>
          ))}
        </div>
        <Button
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
          className="inline-flex items-center gap-1 text-base font-medium text-primary underline-offset-4 hover:underline"
        >
          <ExternalLink aria-hidden className="size-4" />
          {t('planScreen.openNewTab')}
        </a>
      </div>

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
        <div className="rounded-xl bg-[#e4e4e8] px-2 pt-3 pb-4 sm:px-6 sm:pt-4 sm:pb-8 dark:bg-neutral-800">
          <p className="mb-2 text-center text-sm text-foreground/75 sm:mb-3">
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

      {!isResearchMode && (
        <Section
          title={t('planScreen.messageTitle')}
          description={t('planScreen.messageDescription')}
        >
          <div className="flex items-start gap-3 rounded-[14px] bg-parchment p-5">
            <MessageSquareText aria-hidden className="mt-1 size-5 shrink-0 text-muted-foreground" />
            {message.isPending ? (
              <Loading />
            ) : message.isError ? (
              <LoadError error={message.error} />
            ) : (
              <p lang={language} className="text-base whitespace-pre-line">
                {message.data}
              </p>
            )}
          </div>
        </Section>
      )}
    </div>
  )
}
