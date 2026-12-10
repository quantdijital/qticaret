import { SHOP_CODE_PATTERN, shopCodeProblem } from "@qticaret/types/control-plane"

/**
 * The redirect page `panel.<platform>` (adr/0091 addendum 2026-12-02 §1,
 * §4.3): an owner who forgot their panel's address types the shop code
 * and the browser goes to that shop's own panel, `<code>.<platform>`,
 * whose backend checks the e-mail and password.
 *
 * - Deployed (`VITE_SHOP_PANEL_URL_TEMPLATE` set at build,
 *   `https://{code}.<platform>`): the address is built here from the code
 *   alone. Nothing is asked of any server, so the page says nothing about
 *   which codes exist; an unknown code lands on the edge's own "mağaza
 *   bulunamadı" page.
 * - On a developer's machine (no subdomains): the control plane says which
 *   local port the shop's panel is on (`GET /public/shop-entry/:code`,
 *   development and test only).
 *
 * Where the browser goes comes only from the template or the control
 * plane's answer, never from the address bar: no open redirect.
 */

const PLACEHOLDER = "{code}"

/** Where the last code typed is kept, for the owner's next visit. */
export const REMEMBERED_KEY = "qt.shop-entry.code"
/** The Mağaza No an older page kept there; read never, removed on sight. */
export const OLD_REMEMBERED_KEY = "qt.shop-entry.no"

export type EntryOutcome =
  { kind: "go"; url: string } | { kind: "invalid" | "reserved" | "not_found" | "busy" | "failed" }

/** The code as typed, in the form it is checked: trimmed, lower-case. */
export const normalizeCode = (value: string): string => value.trim().toLowerCase()

/** Why a typed code cannot be a shop's (the shared rules), or null. */
export function codeProblem(code: string): "invalid" | "reserved" | null {
  const problem = shopCodeProblem(code)
  return problem === "cp.slug_invalid"
    ? "invalid"
    : problem === "cp.slug_reserved"
      ? "reserved"
      : null
}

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

/** The template filled in, as an http(s) origin; null when it is not one or the code is not a code. */
export function templateUrl(template: string, code: string): string | null {
  if (!template.includes(PLACEHOLDER) || !SHOP_CODE_PATTERN.test(code)) {
    return null
  }
  const url = httpUrl(template.replaceAll(PLACEHOLDER, code))
  return url ? `${url.origin}/` : null
}

/** What follows the code in the template's host (`.<platform>`), shown beside the field; null without one. */
export function templateSuffix(template: string | undefined): string | null {
  const match = template ? /\{code\}(\.[a-z0-9.-]+)/i.exec(template) : null
  return match?.[1]?.toLowerCase() ?? null
}

/** A URL the local control plane answered: held to http(s) on this machine; null otherwise. */
function safeUrl(value: unknown): string | null {
  const url = httpUrl(value)
  return url && (url.hostname === "localhost" || url.hostname === "127.0.0.1") ? url.href : null
}

export async function resolveEntry(
  typed: string,
  options: {
    template: string | undefined
    /** Whether the local lookup may be asked (a development build); a deployed build never asks. */
    local?: boolean
    fetcher?: typeof fetch
  }
): Promise<EntryOutcome> {
  const code = normalizeCode(typed)
  const problem = codeProblem(code)
  if (problem) {
    return { kind: problem }
  }
  if (options.template) {
    const url = templateUrl(options.template, code)
    return url ? { kind: "go", url } : { kind: "failed" }
  }
  // A production build without its template is misbuilt: it says so, never asks a server
  if (options.local === false) {
    return { kind: "failed" }
  }
  try {
    const response = await (options.fetcher ?? fetch)(`/public/shop-entry/${code}`, {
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

/** The code to start with: the address's `?code=`, else the last one typed. */
export function initialCode(fromAddress: string | undefined): string {
  if (fromAddress && codeProblem(fromAddress) === null) {
    return fromAddress
  }
  try {
    // A remembered Mağaza No is no code: dropped, never shown
    window.localStorage.removeItem(OLD_REMEMBERED_KEY)
    const kept = window.localStorage.getItem(REMEMBERED_KEY)
    return kept && codeProblem(kept) === null ? kept : ""
  } catch {
    return ""
  }
}

export function rememberCode(code: string): void {
  try {
    window.localStorage.setItem(REMEMBERED_KEY, code)
  } catch {
    // A browser that keeps nothing: the owner types it again next time
  }
}
