/**
 * Opening a print page or a file beside the panel, also in the installed
 * panel (adr/0094, PWA "standalone"), where there is no browser around it:
 * no tabs, no address bar, and on iOS no back button either.
 *
 * - Android/desktop standalone: `window.open` opens a browser tab (a
 *   Custom Tab on Android) and returns it, as in the browser.
 * - iOS standalone (home screen, `navigator.standalone`): `window.open`
 *   opens the page in a Safari sheet over the panel, closed with "Done";
 *   its share button prints. The sheet is a context of its own: a `blob:`
 *   address made in the panel does not load there, so a file made in the
 *   browser is saved instead (iOS shows it in its preview, with sharing).
 *   Not tried on a device yet: each step falls back rather than leaving
 *   the panel stranded.
 * - A blocked pop-up (`null`): a page opens in this tab with a way back
 *   (`back`); a file is saved, the panel staying where it was.
 * - The store app (Capacitor, adr/0094): no tabs at all. A panel page opens
 *   in the app with its way back; an address elsewhere (the storefront's
 *   preview) goes to the phone's browser, the app staying where it was:
 *   Capacitor hands a top-level navigation off its own origin to the
 *   system (iOS `UIApplication.open`, Android an `ACTION_VIEW` intent).
 */
import { isNativeApp } from "@/features/native/platform"

/** The query parameter a page opened in the panel's own tab reads to show its way back. */
export const BACK_PARAM = "back"

/** Going somewhere in the panel's own tab (an object, so a test can watch it: jsdom does not navigate). */
export const here = {
  go: (url: string): void => {
    window.location.assign(url)
  },
}

/** iOS's home-screen panel: Safari's own flag, only set there. */
export function isIosStandalone(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true
}

// A browser drops tabs and line breaks from an address and reads "\" as "/": "/\t/x.com" is "//x.com"
// eslint-disable-next-line no-control-regex -- control characters are what this rejects
const UNSAFE = /[\u0000- \u007f\\]/

/**
 * A path in the panel to come back to: one of its own pages only (starts
 * with one "/", no scheme or host), never an address elsewhere.
 */
export function safeBack(text: string | undefined): string | null {
  if (!text || text.length > 500 || !text.startsWith("/") || text.startsWith("//")) {
    return null
  }
  return UNSAFE.test(text) ? null : text
}

/**
 * Opens one of the panel's pages (a print page) in a new tab; when none
 * opens, goes there in this tab, telling the page where to come back to.
 */
export function openPage(path: string): void {
  // Not `noopener` in the features: with it the browser returns null whether it opened or not
  const tab = isNativeApp() ? null : window.open(path, "_blank")
  if (tab) {
    tab.opener = null
    return
  }
  const url = new URL(path, window.location.origin)
  url.searchParams.set(BACK_PARAM, `${window.location.pathname}${window.location.search}`)
  here.go(`${url.pathname}${url.search}`)
}

/**
 * At the click, so the browser lets it: an empty tab for an address
 * elsewhere that a request is still to give (the storefront's preview
 * link). None in the store app, which has no tabs: `showOutside` hands
 * the address to the phone's browser there.
 */
export function prepareOutsideTab(): Window | null {
  return isNativeApp() ? null : window.open("about:blank", "_blank")
}

/**
 * Shows an address elsewhere in the tab prepared for it; in the store app,
 * in the phone's browser, never in the app's own view (no way back there).
 * In a browser whose pop-up was blocked, nothing opens, as before.
 */
export function showOutside(tab: Window | null, url: string): void {
  if (tab) {
    tab.opener = null
    tab.location.href = url
    return
  }
  if (isNativeApp() && /^https?:\/\//i.test(url)) {
    here.go(url)
  }
}

/**
 * At the click, so the browser lets it: an empty tab that a file fills
 * once it arrives. None for a `blob:` file in iOS's home-screen panel (the
 * Safari sheet cannot read it), nor when the pop-up was blocked.
 */
export function prepareTab({ blob }: { blob: boolean }): Window | null {
  if (blob && isIosStandalone()) {
    return null
  }
  return window.open("", "_blank")
}

/**
 * Shows a file in the tab prepared for it. Without one, a `blob:` file is
 * saved (the panel stays where it was: navigating the home-screen panel to
 * a PDF leaves no way back on iOS); a link elsewhere opens in this tab.
 */
export function showFile(tab: Window | null, url: string, name: string): void {
  if (tab) {
    tab.opener = null
    tab.location.href = url
    return
  }
  if (!url.startsWith("blob:")) {
    here.go(url)
    return
  }
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.rel = "noopener"
  document.body.append(link)
  link.click()
  link.remove()
}
