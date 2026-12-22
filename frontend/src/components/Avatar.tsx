import { initials } from '@/lib/text'
import { cn } from '@/lib/utils'

/** The initials of a patient, as a quick visual anchor beside the full name. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-11 shrink-0 place-items-center rounded-full bg-primary-soft text-base font-semibold text-primary',
        className,
      )}
    >
      {initials(name)}
    </span>
  )
}
