import { isNativeApp } from "./platform"

/** What a back press closes before it leaves the screen: a window, a sheet, a menu. */
const OPEN_LAYER =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]'

/**
 * Closes the open sheet, window or menu on top, as Escape does (Radix
 * listens for it on the document); whether there was one. A back press
 * closes it rather than leaving the screen under it (spec §6).
 */
export function closeOpenSheet(): boolean {
  if (typeof document === "undefined" || !document.querySelector(OPEN_LAYER)) {
    return false
  }
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true })
  )
  return true
}

let started = false

/**
 * The store app's Android back (spec §6): an open sheet closes first,
 * then the panel goes back a screen; with nothing behind, the app goes to
 * the background rather than closing. A browser's back is the shell's
 * (`usePhoneBack`).
 */
export function startBackButton(): void {
  if (started || !isNativeApp()) {
    return
  }
  started = true
  void (async () => {
    const { App } = await import("@capacitor/app")
    await App.addListener("backButton", ({ canGoBack }) => {
      if (closeOpenSheet()) {
        return
      }
      if (canGoBack) {
        window.history.back()
      } else {
        void App.minimizeApp()
      }
    })
  })()
}
