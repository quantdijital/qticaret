import { notFound, redirect } from "next/navigation"
import { storefrontEnv } from "./env"

/**
 * The panel shortcut (owner decision 2026-11-29): `/yonetim` and `/admin`
 * send the shop's owner to the platform's panel entry (`PANEL_ENTRY_URL`),
 * the shop's Mağaza No filled in (`?no=`), where they sign in to the shop's
 * own panel. The target is the configuration's alone, never the request's:
 * no open redirect. Unset, both addresses are a 404 as before.
 */

/** A Mağaza No (`@qticaret/types/control-plane` `SHOP_NO_PATTERN`). */
const SHOP_NO = /^[1-9][0-9]{5,6}$/

/** Where the shortcut sends the browser, or null when the entry is not configured. */
export function panelEntryTarget(entry: string | undefined, shopNo: string | null): string | null {
  if (!entry) {
    return null
  }
  const url = new URL(entry)
  if (shopNo !== null && SHOP_NO.test(shopNo)) {
    url.searchParams.set("no", shopNo)
  }
  return url.toString()
}

/**
 * How long the shop's number is kept (seconds): it never changes, and a bot
 * walking `/admin` must not call the backend on every hit.
 */
export const SHOP_NO_REVALIDATE = 300

/** The shop's Mağaza No from its backend's public sign-in settings; null when it has none. */
export async function shopNoOf(
  backend: string,
  fetcher: typeof fetch = fetch
): Promise<string | null> {
  try {
    const response = await fetcher(`${backend}/admin/public-config`, {
      headers: { accept: "application/json" },
      next: { revalidate: SHOP_NO_REVALIDATE },
      signal: AbortSignal.timeout(3000),
    })
    if (!response.ok) {
      return null
    }
    const body = (await response.json()) as { shop_no?: unknown }
    return typeof body.shop_no === "string" && SHOP_NO.test(body.shop_no) ? body.shop_no : null
  } catch {
    // The entry still opens; the owner types the number
    return null
  }
}

/** The shortcut page's whole work: a redirect to the entry, else the theme's 404. */
export async function goToPanelEntry(): Promise<never> {
  const env = storefrontEnv()
  if (!env.PANEL_ENTRY_URL) {
    notFound()
  }
  const target = panelEntryTarget(env.PANEL_ENTRY_URL, await shopNoOf(env.MEDUSA_BACKEND_URL))
  if (!target) {
    notFound()
  }
  redirect(target)
}
