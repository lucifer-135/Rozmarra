import { useSyncExternalStore } from 'react'

// One short message that confirms an action, such as "The patient was saved.". It is kept outside
// React so that a message can stay on the screen while the dashboard opens another screen.

export interface Toast {
  id: number
  text: string
}

let current: Toast | null = null
let nextId = 1
const listeners = new Set<() => void>()

function publish(toast: Toast | null) {
  current = toast
  listeners.forEach((notify) => notify())
}

/** Shows a short message. A new message replaces the one before it. */
export function showToast(text: string) {
  publish({ id: nextId++, text })
}

export function dismissToast() {
  publish(null)
}

export function useToast(): Toast | null {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    () => current,
  )
}
