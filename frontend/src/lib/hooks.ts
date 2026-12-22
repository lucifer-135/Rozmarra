import { useQuery } from '@tanstack/react-query'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { fetchConfig, fetchPlanOptions, fetchTemplates } from '@/api/client'
import type { Chance, FastTemplate, MedicineOption } from '@/api/types'

export function useConfig() {
  return useQuery({
    queryKey: ['config'],
    queryFn: fetchConfig,
    staleTime: Infinity,
    retry: false,
  })
}

export function useIsResearchMode(): boolean {
  const config = useConfig()
  // Treat loading or failed config conservatively as research mode so hidden features never flash.
  return config.data?.mode !== 'full'
}

export function useTemplates() {
  return useQuery({ queryKey: ['templates'], queryFn: fetchTemplates, staleTime: Infinity })
}

export function usePlanOptions() {
  return useQuery({ queryKey: ['plan-options'], queryFn: fetchPlanOptions, staleTime: Infinity })
}

/** The short name of a fast in the language of the dashboard, for example "Karva Chauth". */
export function useFastName(): (templateId: string, fallback?: string) => string {
  const { i18n } = useTranslation()
  const templates = useTemplates()
  return (templateId, fallback = '') => {
    const template = templates.data?.find((t: FastTemplate) => t.id === templateId)
    if (!template) return fallback
    return i18n.language === 'hi' ? template.name_hi.split(':')[0] : template.short_name
  }
}

/** The patient's name in the language of the dashboard. */
export function usePatientName(): (patient: { name: string; name_hi: string }) => string {
  const { i18n } = useTranslation()
  return (patient) => (i18n.language === 'hi' ? patient.name_hi : patient.name)
}

/** The name of a medicine in the language of the dashboard. */
export function useMedicineName(): (name: string) => string {
  const { i18n } = useTranslation()
  const options = usePlanOptions()
  return (name) => {
    const medicine = options.data?.medicines.find((m: MedicineOption) => m.name === name)
    if (!medicine) return name
    return i18n.language === 'hi' ? medicine.display_name_hi : medicine.display_name
  }
}

/**
 * The text of a chance, for example "7% (Low)". A chance that rounds to 0% reads "Below 1%",
 * because an estimate from a model is never certain.
 */
export function useChanceText(): (chance: Chance) => string {
  const { t } = useTranslation()
  return (chance) => {
    const word = t(`risk.${chance.word.toLowerCase()}`)
    return chance.percent < 1
      ? t('risk.chanceBelowOne', { word })
      : t('risk.chance', { percent: chance.percent, word })
  }
}

/** The value after it has stayed the same for a short time, to avoid a request for each step. */
export function useDebouncedValue<T>(value: T, delay = 200): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay)
    return () => window.clearTimeout(timer)
  }, [value, delay])
  return settled
}

/** Whether a CSS media query currently matches. Falls back to true when matchMedia is absent. */
export function useMediaQuery(query: string, fallback = true): boolean {
  return useSyncExternalStore(
    (onStoreChange) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return () => {}
      }
      const media = window.matchMedia(query)
      media.addEventListener('change', onStoreChange)
      return () => media.removeEventListener('change', onStoreChange)
    },
    () =>
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(query).matches
        : fallback,
    () => fallback,
  )
}

/** Names the browser tab after the screen, so the doctor can tell several open tabs apart. */
export function usePageTitle(title: string | undefined) {
  const { t } = useTranslation()
  const appName = t('app.name')
  useEffect(() => {
    document.title = title ? `${title} | ${appName}` : appName
  }, [title, appName])
}
