import { useQuery } from '@tanstack/react-query'
import { Activity, CircleAlert, CircleCheck, LoaderCircle, ShieldAlert } from 'lucide-react'
import { Outlet, useMatch } from 'react-router'
import { useTranslation } from 'react-i18next'
import { fetchHealth } from '@/api/client'
import { Button } from '@/components/ui/button'
import { LANGUAGES, type Language } from '@/i18n'
import { GuardedLink, GuardedNavLink } from '@/lib/unsavedChanges'
import { cn } from '@/lib/utils'

function LanguageSwitch() {
  const { t, i18n } = useTranslation()
  const labels: Record<Language, string> = {
    en: t('app.languageEnglish'),
    hi: t('app.languageHindi'),
  }
  return (
    <div role="group" aria-label={t('app.language')} className="flex gap-1 rounded-full bg-white/10 p-1">
      {LANGUAGES.map((language) => (
        <Button
          key={language}
          variant={i18n.language === language ? 'default' : 'ghost'}
          aria-pressed={i18n.language === language}
          lang={language}
          className={cn(
            'h-9 px-4 text-base focus-visible:ring-primary-on-tile/60',
            i18n.language === language
              ? 'bg-white text-frame hover:bg-white/90'
              : 'text-on-frame hover:bg-white/10 hover:text-white',
          )}
          onClick={() => void i18n.changeLanguage(language)}
        >
          {labels[language]}
        </Button>
      ))}
    </div>
  )
}

/** A one-line status of the connection to the Rozmarra service, with an icon and words. */
function ServiceStatus() {
  const { t } = useTranslation()
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth, retry: false })
  let icon = <LoaderCircle aria-hidden className="size-4 animate-spin" />
  let message = t('service.checking')
  if (health.isSuccess) {
    icon = <CircleCheck aria-hidden className="size-4 text-emerald-300" />
    message = t('service.online', { version: health.data.version })
  } else if (health.isError) {
    icon = <CircleAlert aria-hidden className="size-4 text-red-300" />
    message = t('service.offline')
  }
  return (
    <p role="status" className="flex items-center gap-2 text-base">
      {icon}
      {message}
    </p>
  )
}

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'shrink-0 rounded-full px-3 py-1.5 text-base sm:whitespace-nowrap outline-none transition-colors hover:text-white focus-visible:ring-3 focus-visible:ring-primary-on-tile/60',
    isActive
      ? 'font-semibold text-white underline decoration-primary-on-tile decoration-2 underline-offset-8'
      : 'text-on-frame',
  )

export function Layout() {
  const { t } = useTranslation()
  // The home page is a stack of full-width bands, so it brings its own width and spacing.
  const isHome = useMatch('/') !== null
  return (
    <div className="glucose-frame flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:ring-3 focus:ring-ring/50"
      >
        {t('app.skipToContent')}
      </a>
      {/* A slim bar that stays at the top from md up and lets the gradient show through, like frosted glass. */}
      <header className="z-40 [view-transition-name:site-header] border-b border-white/10 bg-frame/50 backdrop-blur-xl backdrop-saturate-150 md:sticky md:top-0">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2">
          <GuardedLink
            to="/"
            viewTransition
            title={t('app.subtitle')}
            className="flex items-center gap-2 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-primary-on-tile/60"
          >
            <Activity aria-hidden className="size-6 text-primary-on-tile" />
            <span className="text-xl font-semibold tracking-[-0.015em] text-white">{t('app.name')}</span>
          </GuardedLink>
          <nav
            aria-label={t('nav.main')}
            className="order-last flex w-full flex-wrap gap-1 md:order-none md:w-auto md:flex-1"
          >
            <GuardedNavLink viewTransition to="/" end className={navLinkClass}>
              {t('nav.home')}
            </GuardedNavLink>
            <GuardedNavLink viewTransition to="/patients" className={navLinkClass}>
              {t('nav.patients')}
            </GuardedNavLink>
            <GuardedNavLink viewTransition to="/about" className={navLinkClass}>
              {t('nav.about')}
            </GuardedNavLink>
          </nav>
          <div className="ml-auto md:ml-0">
            <LanguageSwitch />
          </div>
        </div>
      </header>

      <main
        id="main"
        tabIndex={-1}
        // The page content sits on a light rounded panel above the teal frame.
        className={cn(
          'mx-auto my-2 w-[calc(100%-1rem)] flex-1 overflow-clip rounded-[18px] bg-parchment shadow-[0_20px_60px_rgba(0,0,0,0.25)] outline-none md:my-5 md:w-[calc(100%-3rem)] md:rounded-3xl',
          !isHome && 'max-w-7xl px-4 py-10 md:px-10 md:py-14',
        )}
      >
        <Outlet />
      </main>

      <footer className="border-t border-white/[0.08]">
        <div className="mx-auto grid max-w-7xl gap-3 px-4 py-8 text-on-frame-muted">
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
    </div>
  )
}
