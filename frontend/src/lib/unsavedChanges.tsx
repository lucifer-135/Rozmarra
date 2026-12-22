import { type ComponentProps, type MouseEvent, useEffect, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { flushSync } from 'react-dom'
import { Link, NavLink, useNavigate } from 'react-router'

const dirtySources = new Set<string>()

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

function shouldPrompt(event: MouseEvent<HTMLAnchorElement>, target?: string): boolean {
  return isPlainClick(event, target) && dirtySources.size > 0
}

type LinkProps = ComponentProps<typeof Link>

/**
 * Returns a click handler that asks before leaving unsaved changes and, when asked, changes the
 * screen inside a browser view transition. React Router starts view transitions only with its data
 * router, and this app uses BrowserRouter, so the links start the transition themselves.
 */
function useGuardedClick({
  onClick,
  target,
  to,
  replace,
  state,
  viewTransition,
}: Pick<LinkProps, 'onClick' | 'target' | 'to' | 'replace' | 'state' | 'viewTransition'>) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event)
    if (shouldPrompt(event, target) && !window.confirm(t('common.unsavedChangesConfirm'))) {
      event.preventDefault()
      return
    }
    // Browsers without view transitions, and clicks that open a new tab, keep the normal link.
    if (viewTransition && isPlainClick(event, target) && 'startViewTransition' in document) {
      event.preventDefault()
      document.startViewTransition(() => {
        flushSync(() => navigate(to, { replace, state }))
      })
    }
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
