/**
 * The panel entry (owner decision 2026-11-29, adr/0091): a shop's owner
 * types the Mağaza No and the browser goes to that shop's own panel, whose
 * backend checks the e-mail and password.
 *
 * - Deployed (`VITE_SHOP_PANEL_URL_TEMPLATE` set at build,
 *   `https://{shop_no}.panel.<platform>`): the address is built here from
 *   the number alone. Nothing is asked of the control plane, so there is no
 *   lookup to walk; an unknown number lands on the edge's own "mağaza
 *   bulunamadı" page (F16).
 * - On a developer's machine (no subdomains): the control plane says which
 *   local port the shop's panel is on (`GET /public/shop-entry/:no`,
 *   development and test only).
 *
 * Where the browser goes comes only from the template or the control
 * plane's answer, never from the address bar: no open redirect.
 */

/** A Mağaza No (`@qticaret/types/control-plane` `SHOP_NO_PATTERN`). */
export const SHOP_NO = /^[1-9][0-9]{5,6}$/

const PLACEHOLDER = "{shop_no}"

/** Where the last number typed is kept, for the owner's next visit. */
export const REMEMBERED_KEY = "qt.shop-entry.no"

export type EntryOutcome =
  { kind: "go"; url: string } | { kind: "invalid" | "not_found" | "busy" | "failed" }

/** An http(s) URL, or null (not a URL, another scheme). `new URL`: older browsers lack `URL.parse`. */
function httpUrl(value: unknown): URL | null {
  if (typeof value !== "string") {
    return null
  }
  try {
    const url = new URL(value)
    return url.protocol === "https:" || url.protocol === "http:" ? url : null
  } catch {
    return null
  }
}

/** The template filled in, as an http(s) origin; null when it is not one. */
export function templateUrl(template: string, shopNo: string): string | null {
  if (!template.includes(PLACEHOLDER)) {
    return null
  }
  const url = httpUrl(template.replaceAll(PLACEHOLDER, shopNo))
  return url ? `${url.origin}/` : null
}

/** A URL the control plane answered, held to http(s); null otherwise. */
function safeUrl(value: unknown): string | null {
  return httpUrl(value)?.href ?? null
}

export async function resolveEntry(
  shopNo: string,
  options: { template: string | undefined; fetcher?: typeof fetch }
): Promise<EntryOutcome> {
  if (!SHOP_NO.test(shopNo)) {
    return { kind: "invalid" }
  }
  if (options.template) {
    const url = templateUrl(options.template, shopNo)
    return url ? { kind: "go", url } : { kind: "failed" }
  }
  try {
    const response = await (options.fetcher ?? fetch)(`/public/shop-entry/${shopNo}`, {
      headers: { accept: "application/json" },
    })
    if (response.status === 404) {
      return { kind: "not_found" }
    }
    if (response.status === 429) {
      return { kind: "busy" }
    }
    if (!response.ok) {
      return { kind: "failed" }
    }
    const url = safeUrl(((await response.json()) as { url?: unknown }).url)
    return url ? { kind: "go", url } : { kind: "failed" }
  } catch {
    return { kind: "failed" }
  }
}

/** The number to start with: the address's `?no=` (the storefront's shortcut), else the last one typed. */
export function initialShopNo(fromAddress: string | undefined): string {
  if (fromAddress && SHOP_NO.test(fromAddress)) {
    return fromAddress
  }
  try {
    const kept = window.localStorage.getItem(REMEMBERED_KEY)
    return kept && SHOP_NO.test(kept) ? kept : ""
  } catch {
    return ""
  }
}

export function rememberShopNo(shopNo: string): void {
  try {
    window.localStorage.setItem(REMEMBERED_KEY, shopNo)
  } catch {
    // A browser that keeps nothing: the owner types it again next time
  }
}
