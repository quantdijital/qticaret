import { useSyncExternalStore } from "react"

let shown = 0
const listeners = new Set<() => void>()

/** An action bar came (`1`) or went (`-1`): the root says whether one stands. */
export function countActionBar(by: 1 | -1) {
  shown += by
  document.documentElement.toggleAttribute("data-action-bar", shown > 0)
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Whether an action bar stands at the screen's foot now (the tab bar steps aside for it). */
export function useActionBarShown(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => shown > 0,
    () => false
  )
}
