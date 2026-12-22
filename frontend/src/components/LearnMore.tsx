import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { splitLede } from '@/lib/text'
import { cn } from '@/lib/utils'

/**
 * Extra explanation that stays folded until the reader asks for it, so that each screen shows one
 * headline and one short line. A native <details> element keeps the text in the page for screen
 * readers and for search, and it works without JavaScript.
 */
export function LearnMore({ children, className }: { children: ReactNode; className?: string }) {
  const { t } = useTranslation()
  return (
    <details className={cn('group/more', className)}>
      <summary className="inline-flex min-h-6 w-fit cursor-pointer list-none items-center gap-1 rounded-md py-1 text-base font-medium text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span className="group-open/more:hidden">{t('common.learnMore')}</span>
        <span className="hidden group-open/more:inline">{t('common.showLess')}</span>
        <ChevronDown
          aria-hidden
          className="size-4 transition-transform duration-200 ease-out-strong group-open/more:rotate-180"
        />
      </summary>
      <div className="mt-3 grid gap-3 text-base text-muted-foreground">{children}</div>
    </details>
  )
}

/** A folded part of a card, for example technical details that few doctors need every day. */
export function Disclosure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group/fold rounded-xl bg-parchment">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-2.5 font-medium outline-none hover:bg-primary-soft focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        {label}
        <ChevronDown
          aria-hidden
          className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 ease-out-strong group-open/fold:rotate-180"
        />
      </summary>
      <div className="px-4 pt-1 pb-4">{children}</div>
    </details>
  )
}

/**
 * The first sentence and any safety or limit sentences stay visible, and the remaining text
 * folds into "Learn more".
 */
export function Lede({ text, className }: { text: string; className?: string }) {
  const { visible, hidden } = splitLede(text)
  return (
    <div className={cn('grid gap-2', className)}>
      <p className="text-base text-muted-foreground">{visible}</p>
      {hidden && (
        <LearnMore>
          <p>{hidden}</p>
        </LearnMore>
      )}
    </div>
  )
}

/** The title of a screen, in the large display size, with a short line under it. */
export function PageHeader({ title, lede, level = 1 }: { title: string; lede?: string; level?: 1 | 2 }) {
  const Heading = level === 1 ? 'h1' : 'h2'
  return (
    <header className="grid gap-2">
      <Heading className="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] md:text-4xl">
        {title}
      </Heading>
      {lede && <Lede text={lede} className="max-w-[62ch]" />}
    </header>
  )
}
