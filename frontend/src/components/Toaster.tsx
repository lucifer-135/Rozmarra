import { CircleCheck, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { dismissToast, useToast } from '@/lib/toast'

const VISIBLE_MS = 6000

/**
 * Shows the confirmation of the last action at the bottom of the screen and reads it aloud to
 * screen readers. The message stays while the pointer or the focus is on it.
 */
export function Toaster() {
  const { t } = useTranslation()
  const toast = useToast()
  const [isHeld, setIsHeld] = useState(false)

  useEffect(() => {
    if (!toast || isHeld) return
    const timer = window.setTimeout(dismissToast, VISIBLE_MS)
    return () => window.clearTimeout(timer)
  }, [toast, isHeld])

  return (
    <div
      role="status"
      className="no-print pointer-events-none fixed inset-x-0 bottom-[calc(var(--tab-bar-height)+1rem)] z-50 flex justify-center px-4"
    >
      {toast && (
        <div
          key={toast.id}
          className="motion-enter-drop pointer-events-auto flex max-w-lg items-center gap-3 rounded-xl bg-foreground py-2 pr-2 pl-4 text-base text-background shadow-[0_12px_32px_rgba(16,39,43,0.35)]"
          onPointerEnter={() => setIsHeld(true)}
          onPointerLeave={() => setIsHeld(false)}
          onFocus={() => setIsHeld(true)}
          onBlur={() => setIsHeld(false)}
        >
          <CircleCheck aria-hidden className="size-5 shrink-0 text-primary-on-tile" />
          <p>{toast.text}</p>
          <button
            type="button"
            aria-label={t('common.dismiss')}
            onClick={() => {
              setIsHeld(false)
              dismissToast()
            }}
            className="grid size-9 shrink-0 place-items-center rounded-lg outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-primary-on-tile"
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
      )}
    </div>
  )
}
