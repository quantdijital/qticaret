import { useSyncExternalStore } from "react"

/**
 * Chrome's offer to install the panel (`beforeinstallprompt`, Android and
 * desktop Chrome/Edge): held from boot, since it comes before the
 * dashboard draws, so "Paneli telefona kur" can offer it on a click.
 * Safari has none: an iPhone adds the panel through Share.
 */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<unknown>
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>
}

let held: BeforeInstallPromptEvent | null = null
const listeners = new Set<() => void>()

const notify = () => {
  for (const listener of listeners) {
    listener()
  }
}

/** Starts listening; once, from main.tsx. */
export function captureInstallPrompt(): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    // The panel offers it itself (the dashboard's card), not the browser's bar
    event.preventDefault()
    held = event as BeforeInstallPromptEvent
    notify()
  })
  window.addEventListener("appinstalled", () => {
    held = null
    notify()
  })
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Whether the browser offers to install the panel now. */
export function useInstallOffer(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => held !== null,
    () => false
  )
}

/** Where the browser remembers the dashboard's install card was closed: once, for good. */
export const INSTALL_CARD_KEY = "qt.panel.install.card.closed"

export function installCardClosed(): boolean {
  try {
    return window.localStorage.getItem(INSTALL_CARD_KEY) === "1"
  } catch {
    return false
  }
}

export function closeInstallCard(): void {
  try {
    window.localStorage.setItem(INSTALL_CARD_KEY, "1")
  } catch {
    // A browser that keeps nothing: closed for this visit only
  }
}

/** Shows the browser's own install question; true when the member installed. */
export async function promptInstall(): Promise<boolean> {
  const offer = held
  if (!offer) {
    return false
  }
  // An offer is good for one question
  held = null
  notify()
  await offer.prompt()
  const choice = await offer.userChoice
  return choice.outcome === "accepted"
}
