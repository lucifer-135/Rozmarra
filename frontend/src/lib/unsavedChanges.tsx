import { type ComponentProps, type MouseEvent, useEffect, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink } from 'react-router'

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

function shouldPrompt(event: MouseEvent<HTMLAnchorElement>, target?: string): boolean {
  if (event.defaultPrevented) return false
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return false
  }
  if (target && target !== '_self') return false
  return dirtySources.size > 0
}

export function GuardedLink({ onClick, target, ...props }: ComponentProps<typeof Link>) {
  const { t } = useTranslation()
  return (
    <Link
      {...props}
      target={target}
      onClick={(event) => {
        onClick?.(event)
        if (shouldPrompt(event, target) && !window.confirm(t('common.unsavedChangesConfirm'))) {
          event.preventDefault()
        }
      }}
    />
  )
}

export function GuardedNavLink({ onClick, target, ...props }: ComponentProps<typeof NavLink>) {
  const { t } = useTranslation()
  return (
    <NavLink
      {...props}
      target={target}
      onClick={(event) => {
        onClick?.(event)
        if (shouldPrompt(event, target) && !window.confirm(t('common.unsavedChangesConfirm'))) {
          event.preventDefault()
        }
      }}
    />
  )
}
