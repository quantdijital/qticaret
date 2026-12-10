import { useEffect } from "react"

/** Typing in a field: the page's own keys stay out of the way. */
export const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

/** Something modal is open (a dialog, a menu): its keys are its own. */
const somethingOpen = () =>
  document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]') !== null

/**
 * The panel's two keys (docs/18 §7 "Komut paleti"): ⌘K (Ctrl K) opens or
 * closes the palette from anywhere, a field included, as in every tool that
 * has one; "/" puts the cursor in the page's list search (`data-list-search`)
 * or, with none, opens the palette, never while typing or with a dialog or
 * menu open, so a "/" in an address or a note is a "/".
 */
export function usePaletteKeys(toggle: () => void, show: () => void): void {
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault()
        toggle()
        return
      }
      if (
        event.key !== "/" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.defaultPrevented ||
        isTyping(event.target) ||
        somethingOpen()
      ) {
        return
      }
      event.preventDefault()
      const search = document.querySelector<HTMLInputElement>("input[data-list-search]")
      if (search) {
        search.focus()
        search.select()
      } else {
        show()
      }
    }
    document.addEventListener("keydown", keys)
    return () => {
      document.removeEventListener("keydown", keys)
    }
  }, [toggle, show])
}
