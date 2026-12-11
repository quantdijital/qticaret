const EVENT = "qt:open-command"

/**
 * Opens the command menu from elsewhere than the top bar ("Daha fazla"'s
 * search field on a phone, spec §4): the one menu the top bar holds, so
 * ⌘K never has two.
 */
export function openCommandMenu() {
  window.dispatchEvent(new Event(EVENT))
}

/** The top bar's side: `open` runs whenever someone asks; returns the unsubscribe. */
export function onOpenCommandMenu(open: () => void): () => void {
  window.addEventListener(EVENT, open)
  return () => {
    window.removeEventListener(EVENT, open)
  }
}
