import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  ChartSpline,
  CircleCheck,
  House,
  LoaderCircle,
  type LucideIcon,
  ShieldAlert,
  Unplug,
  UsersRound,
} from 'lucide-react'
import { useLayoutEffect } from 'react'
import { Outlet, useLocation, useMatch, useNavigationType } from 'react-router'
import { useTranslation } from 'react-i18next'
import { fetchHealth } from '@/api/client'
import { PatientSearch } from '@/components/PatientSearch'
import { Toaster } from '@/components/Toaster'
import { Button } from '@/components/ui/button'
import { UnsavedChangesDialog } from '@/components/UnsavedChangesDialog'
import { LANGUAGES, type Language } from '@/i18n'
import { GuardedLink, GuardedNavLink } from '@/lib/unsavedChanges'
import { cn } from '@/lib/utils'

const RECONNECT_MS = 10_000

function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    retry: false,
    // While the service is unreachable, the dashboard keeps trying, so that the notice disappears
    // by itself when the service is back.
    refetchInterval: (query) => (query.state.status === 'error' ? RECONNECT_MS : false),
  })
}

function LanguageSwitch() {
  const { t, i18n } = useTranslation()
  const labels: Record<Language, string> = {
    en: t('app.languageEnglish'),
    hi: t('app.languageHindi'),
  }
  return (
    <div
      role="group"
      aria-label={t('app.language')}
      className="flex rounded-[10px] border border-white/25 p-0.5"
    >
      {LANGUAGES.map((language) => (
        <button
          key={language}
          type="button"
          aria-pressed={i18n.language === language}
          lang={language}
          className={cn(
            'h-9.5 rounded-lg px-3 text-base font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-primary-on-tile',
            i18n.language === language
              ? 'bg-white text-frame'
              : 'text-on-frame hover:bg-white/10 hover:text-white',
          )}
          onClick={() => void i18n.changeLanguage(language)}
        >
          {labels[language]}
        </button>
      ))}
    </div>
  )
}

/** A one-line status of the connection to the Rozmarra service, with an icon and words. */
function ServiceStatus() {
  const { t } = useTranslation()
  const health = useHealth()
  // The notice at the top of the page reports a lost connection, so the footer does not repeat it.
  if (health.isError) return null
  return (
    <p role="status" className="no-print flex items-center gap-2 text-base">
      {health.isSuccess ? (
        <CircleCheck aria-hidden className="size-4 shrink-0 text-emerald-300" />
      ) : (
        <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin" />
      )}
      {health.isSuccess
        ? t('service.online', { version: health.data.version })
        : t('service.checking')}
    </p>
  )
}

/** Tells the doctor at the top of every screen that the service cannot be reached. */
function OfflineNotice() {
  const { t } = useTranslation()
  const health = useHealth()
  if (!health.isError) return null
  return (
    <div
      role="alert"
      className="mx-auto mt-2 flex w-[calc(100%-1rem)] max-w-[84rem] flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-[#fff4e0] px-4 py-3 text-base text-[#4a2c00] md:mt-5 md:w-[calc(100%-3rem)] md:px-6"
    >
      <Unplug aria-hidden className="size-5 shrink-0" />
      <div className="min-w-0 flex-1 basis-72">
        <p className="font-semibold">{t('service.offlineTitle')}</p>
        <p>{t('service.offline')}</p>
      </div>
      <Button
        variant="outline"
        disabled={health.isFetching}
        onClick={() => void health.refetch()}
      >
        {t('common.retry')}
      </Button>
    </div>
  )
}

const NAV_ITEMS: { key: 'home' | 'patients' | 'about'; to: string; icon: LucideIcon }[] = [
  { key: 'home', to: '/', icon: House },
  { key: 'patients', to: '/patients', icon: UsersRound },
  { key: 'about', to: '/about', icon: ChartSpline },
]

// On phones the links are a bar at the bottom of the screen, within reach of the thumb. From md up
// they are a row in the header.
const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex items-center justify-center gap-0.5 rounded-lg text-base transition-colors outline-none focus-visible:ring-3 focus-visible:ring-primary-on-tile max-md:h-15 max-md:flex-1 max-md:flex-col md:px-3 md:py-2 md:whitespace-nowrap',
    isActive
      ? 'font-semibold text-white md:bg-white/15'
      : 'text-on-frame hover:text-white md:hover:bg-white/8',
  )

function MainNavigation() {
  const { t } = useTranslation()
  return (
    <nav
      aria-label={t('nav.main')}
      className="flex flex-wrap gap-1 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-40 max-md:border-t max-md:border-white/15 max-md:bg-frame max-md:px-2 max-md:pb-[env(safe-area-inset-bottom)] md:flex-1"
    >
      {NAV_ITEMS.map(({ key, to, icon: Icon }) => (
        // The full label is the name of the link on every screen size. The short label that small
        // screens show is a part of it.
        <GuardedNavLink
          key={key}
          viewTransition
          to={to}
          end={to === '/'}
          aria-label={t(`nav.${key}`)}
          className={navLinkClass}
        >
          <Icon aria-hidden className="size-5 md:hidden" />
          <span className="xl:hidden">{t(`nav.short.${key}`)}</span>
          <span className="max-xl:hidden">{t(`nav.${key}`)}</span>
        </GuardedNavLink>
      ))}
    </nav>
  )
}

/** Starts every new screen at its top. The back button returns to the earlier scroll position. */
function useScrollToTop() {
  const { pathname } = useLocation()
  const navigationType = useNavigationType()
  useLayoutEffect(() => {
    if (navigationType !== 'POP') window.scrollTo(0, 0)
  }, [pathname, navigationType])
}

export function Layout() {
  const { t } = useTranslation()
  // The home page is a stack of full-width bands, so it brings its own width and spacing.
  const isHome = useMatch('/') !== null
  useScrollToTop()
  return (
    <div className="glucose-frame flex min-h-screen flex-col max-md:pb-(--tab-bar-height)">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:ring-3 focus:ring-ring"
      >
        {t('app.skipToContent')}
      </a>
      <header className="no-print relative z-40 border-b border-white/10 [view-transition-name:site-header] md:sticky md:top-0">
        {/* The frosted glass is its own layer. A blur on the header itself would hold the bottom bar
            of the phone layout inside the header. */}
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-frame/95 backdrop-blur-xl"
        />
        <div className="mx-auto flex max-w-[84rem] items-center gap-x-3 px-4 py-1.5 md:h-[calc(var(--header-height)-1px)] md:gap-x-5 md:px-6 md:py-0">
          <GuardedLink
            to="/"
            viewTransition
            title={t('app.subtitle')}
            className="mr-auto flex items-center gap-2 rounded-lg py-1 outline-none focus-visible:ring-3 focus-visible:ring-primary-on-tile md:mr-1"
          >
            <Activity aria-hidden className="size-6 text-primary-on-tile" />
            <span className="text-xl font-semibold tracking-[-0.015em] text-white">
              {t('app.name')}
            </span>
          </GuardedLink>
          <MainNavigation />
          <PatientSearch />
          <LanguageSwitch />
        </div>
      </header>

      <OfflineNotice />
      <main
        id="main"
        tabIndex={-1}
        // The page content sits on a light rounded panel above the teal frame.
        className={cn(
          'mx-auto my-2 w-[calc(100%-1rem)] flex-1 overflow-clip rounded-[18px] bg-parchment shadow-[0_20px_60px_rgba(0,0,0,0.25)] outline-none md:my-5 md:w-[calc(100%-3rem)] md:rounded-3xl',
          !isHome && 'max-w-[84rem] px-4 py-6 md:px-10 md:py-9',
        )}
      >
        <Outlet />
      </main>

      <footer className="border-t border-white/[0.08]">
        <div className="mx-auto grid max-w-[84rem] gap-3 px-4 py-6 text-on-frame-muted md:px-6">
          <div role="note" className="flex items-start gap-3 text-base">
            <ShieldAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-primary-on-tile" />
            <div>
              <p className="font-medium text-white">{t('notice.clinical')}</p>
              <p>{t('notice.prototype')}</p>
            </div>
          </div>
          <ServiceStatus />
        </div>
      </footer>
      <Toaster />
      <UnsavedChangesDialog />
    </div>
  )
}
