import { type ComponentProps, type MouseEvent, useEffect, useId, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { Link, NavLink, type NavigateOptions, type To, useNavigate } from 'react-router'

const dirtySources = new Set<string>()

// The change of screen that waits for the doctor's answer. UnsavedChangesDialog shows the question.
let waitingToLeave: (() => void) | null = null
const listeners = new Set<() => void>()

function setWaitingToLeave(leave: (() => void) | null) {
  waitingToLeave = leave
  listeners.forEach((notify) => notify())
}

/** The question about unsaved changes, for the one dialog in the layout that asks it. */
export function useLeaveQuestion() {
  const leave = useSyncExternalStore(
    (notify) => {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    () => waitingToLeave,
  )
  return {
    isAsking: leave !== null,
    stay: () => setWaitingToLeave(null),
    leave: () => {
      setWaitingToLeave(null)
      leave?.()
    },
  }
}

/** Records whether the current screen has unsaved changes so in-app links can warn first. */
export function useUnsavedChangesGuard(isDirty: boolean) {
  const id = useId()
  useEffect(() => {
    if (isDirty) {
      dirtySources.add(id)
    } else {
      dirtySources.delete(id)
    }
    return () => {
      dirtySources.delete(id)
    }
  }, [id, isDirty])
}

function isPlainClick(event: MouseEvent<HTMLAnchorElement>, target?: string): boolean {
  if (event.defaultPrevented) return false
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return false
  }
  return !target || target === '_self'
}

type LinkProps = ComponentProps<typeof Link>

/**
 * Returns a function that changes the screen. It asks first when the current screen has unsaved
 * changes, and it changes the screen inside a browser view transition when asked. React Router
 * starts view transitions only with its data router, and this app uses BrowserRouter, so the
 * transition starts here.
 */
export function useGuardedNavigate() {
  const navigate = useNavigate()
  return (to: To, { viewTransition, ...options }: NavigateOptions = {}) => {
    const go = () => {
      if (viewTransition && 'startViewTransition' in document) {
        document.startViewTransition(() => {
          flushSync(() => navigate(to, options))
        })
      } else {
        void navigate(to, options)
      }
    }
    if (dirtySources.size > 0) setWaitingToLeave(go)
    else go()
  }
}

function useGuardedClick({
  onClick,
  target,
  to,
  replace,
  state,
  viewTransition,
}: Pick<LinkProps, 'onClick' | 'target' | 'to' | 'replace' | 'state' | 'viewTransition'>) {
  const guardedNavigate = useGuardedNavigate()
  return (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event)
    // A click that opens a new tab leaves the current screen as it is, so the browser handles it.
    if (!isPlainClick(event, target)) return
    event.preventDefault()
    guardedNavigate(to, { replace, state, viewTransition })
  }
}

export function GuardedLink({ onClick, target, viewTransition, ...props }: LinkProps) {
  const handleClick = useGuardedClick({ onClick, target, viewTransition, ...props })
  return <Link {...props} target={target} onClick={handleClick} />
}

export function GuardedNavLink({
  onClick,
  target,
  viewTransition,
  ...props
}: ComponentProps<typeof NavLink>) {
  const handleClick = useGuardedClick({ onClick, target, viewTransition, ...props })
  return <NavLink {...props} target={target} onClick={handleClick} />
}
