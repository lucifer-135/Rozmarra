import { ArrowRight, type LucideIcon } from 'lucide-react'
import { GuardedLink } from '@/lib/unsavedChanges'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** Explains why a screen has nothing to show yet and leads to the step that comes next. */
export function EmptyNotice({
  icon: Icon,
  title,
  body,
  linkTo,
  linkLabel,
  headingLevel = 2,
}: {
  icon: LucideIcon
  title?: string
  body: string
  linkTo: string
  linkLabel: string
  headingLevel?: 1 | 2
}) {
  const Heading = headingLevel === 1 ? 'h1' : 'h2'
  return (
    <div className="grid justify-items-start gap-4 rounded-2xl bg-card p-6 text-base ring-1 ring-border sm:p-8">
      <span className="grid size-12 place-items-center rounded-full bg-primary-soft text-primary">
        <Icon aria-hidden className="size-6" />
      </span>
      <div className="grid max-w-[60ch] gap-1.5">
        {title && <Heading className="text-2xl leading-tight font-semibold">{title}</Heading>}
        <p className={cn(title && 'text-muted-foreground')}>{body}</p>
      </div>
      <GuardedLink
        to={linkTo}
        className={cn(buttonVariants({ variant: 'outline' }), 'h-auto min-h-10 py-2 text-base whitespace-normal max-md:min-h-11')}
      >
        {linkLabel}
        <ArrowRight aria-hidden />
      </GuardedLink>
    </div>
  )
}
