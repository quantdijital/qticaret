import { notFound, redirect } from "next/navigation"
import { panelOrigins, storefrontEnv } from "./env"

/**
 * The panel shortcut (adr/0091 addendum 2026-12-02 §4.5): `/yonetim` and
 * `/admin` send the shop's owner straight to the shop's own panel,
 * `PANEL_ORIGIN` (`https://<code>.<platform>`; the dev panel in
 * development when unset). The target is the configuration's alone, an
 * origin the server checked when it started, never the request's: no open
 * redirect. Nothing is asked of the backend. Unset when deployed, both
 * addresses are a 404.
 */

/** Where the shortcut sends the browser, or null when no panel is configured. */
export function panelEntryTarget(origins: readonly string[]): string | null {
  const [origin] = origins
  return origin ? `${origin}/` : null
}

/** The shortcut page's whole work: a redirect to the shop's panel, else the theme's 404. */
export function goToPanelEntry(): never {
  const target = panelEntryTarget(panelOrigins(storefrontEnv()))
  if (!target) {
    notFound()
  }
  redirect(target)
}
