import type { ReactNode } from 'react'
import { Lede } from '@/components/LearnMore'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

export function Section({
  title,
  description,
  children,
  className,
  action,
  id,
  tabIndex,
}: {
  title: string
  description?: ReactNode
  children: ReactNode
  className?: string
  action?: ReactNode
  // A link to the section needs an id, and a tabIndex of -1 so that the section can take the focus.
  id?: string
  tabIndex?: number
}) {
  return (
    <Card id={id} tabIndex={tabIndex} className={cn('gap-4', className)}>
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>
            <h2 className="text-xl leading-tight font-semibold">{title}</h2>
          </CardTitle>
          {/* A text description shows its first sentence; the rest folds into "Learn more". */}
          {typeof description === 'string' ? (
            <Lede text={description} className="max-w-[75ch]" />
          ) : (
            description && <CardDescription className="text-base">{description}</CardDescription>
          )}
        </div>
        {action}
      </CardHeader>
      <CardContent className="grid gap-4 text-base">{children}</CardContent>
    </Card>
  )
}

/** A single number with its label, for example the average glucose over 14 days. */
export function StatTile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl bg-parchment p-4">
      <p className="text-base text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl leading-tight font-semibold tabular-nums">{value}</p>
      {note && <p className="mt-1 text-base text-muted-foreground">{note}</p>}
    </div>
  )
}
