/**
 * What a confirmation is about: the button that asked for it, so the
 * question opens beside it instead of in the middle of the screen (the
 * owner, 2026-12-11: "ortada 'laps' diye görünmesi hoşuma gitmiyor").
 * A choice in a menu stands for the menu's button, as the menu closes. A
 * question with no button behind it (a shortcut, a route) gets none and
 * opens as a side panel.
 */

const CONTROL = 'button, a[href], [role="button"]'
const MENU_ITEM = '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]'
const OPEN_MENU_BUTTON = '[aria-haspopup="menu"][aria-expanded="true"]'
// A press older than this asked for something else
const FRESH_MS = 1500

let pressed: { element: HTMLElement; at: number } | null = null
let tracking = false

function openMenuButton(): HTMLElement | null {
  return document.querySelector<HTMLElement>(OPEN_MENU_BUTTON)
}

function remember(event: Event) {
  const target = event.target instanceof Element ? event.target : null
  const item = target?.closest(MENU_ITEM)
  const element = item ? openMenuButton() : target?.closest<HTMLElement>(CONTROL)
  pressed = element ? { element, at: Date.now() } : null
}

/** Starts listening for presses (once, in a browser). */
export function trackConfirmAnchors() {
  if (tracking || typeof document === "undefined") {
    return
  }
  tracking = true
  document.addEventListener("pointerdown", remember, true)
}

function onScreen(element: HTMLElement | null | undefined): element is HTMLElement {
  if (!element?.isConnected) {
    return false
  }
  const box = element.getBoundingClientRect()
  return (
    box.width > 0 &&
    box.height > 0 &&
    box.bottom > 0 &&
    box.top < window.innerHeight &&
    box.right > 0 &&
    box.left < window.innerWidth
  )
}

/** The control a confirmation opening now belongs to, or null. */
export function findConfirmAnchor(): HTMLElement | null {
  if (pressed && Date.now() - pressed.at < FRESH_MS && onScreen(pressed.element)) {
    return pressed.element
  }
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) {
    return null
  }
  if (active.closest(MENU_ITEM)) {
    const button = openMenuButton()
    return onScreen(button) ? button : null
  }
  return active.matches(CONTROL) && onScreen(active) ? active : null
}

const GAP = 6
const EDGE = 8

/**
 * Where a box goes beside `anchor`: under it, its right edge on the
 * anchor's; above it when there is no room under; always inside the screen.
 */
export function placeBeside(anchor: HTMLElement, box: HTMLElement) {
  const at = anchor.getBoundingClientRect()
  const width = box.offsetWidth
  const height = box.offsetHeight
  const below = at.bottom + GAP
  const top =
    below + height <= window.innerHeight - EDGE ? below : Math.max(EDGE, at.top - GAP - height)
  const left = Math.min(Math.max(EDGE, at.right - width), window.innerWidth - width - EDGE)
  box.style.top = `${String(Math.round(top))}px`
  box.style.left = `${String(Math.round(left))}px`
}
