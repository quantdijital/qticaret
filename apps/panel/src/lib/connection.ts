import { selectedShop, shopOrigin } from "./app/shops"
import { deviceSecretStore } from "./app/secure-storage"
import { createTokenStore } from "./app/tokens"
import type { TokenStore } from "./app/tokens"

/**
 * Where the panel's requests go and how they prove who sends them
 * (adr/0094 Ek 2026-12-11). Two builds of the same code:
 * - `web` (the default): served from the backend's own host (adr/0022 §4);
 *   same origin, the session cookie. Every helper here does exactly what
 *   the call sites did before (`fetch(path, init)` as given).
 * - `app` (`vite build --mode app`, the Capacitor app): the chosen shop's
 *   backend origin, the app's bearer token (`app/tokens.ts`), no cookies.
 *   A request to any other origin never carries the token.
 */

export type BuildTarget = "web" | "app"

export const BUILD_TARGET: BuildTarget = import.meta.env.VITE_TARGET === "app" ? "app" : "web"

export const isAppBuild = (): boolean => BUILD_TARGET === "app"

/**
 * Whether the panel may show what is bought (the plan and its payment, AI
 * and e-mail credit packs) and every way to it: the web panel only. The
 * app shows none of it (App Store 3.1.1, Google Play Payments policy).
 */
export const purchasesAllowed = (): boolean => !isAppBuild()

// A URL needs a base before a shop is chosen; nothing is ever sent to it
const NO_SHOP = "https://shop.invalid"

export interface ConnectionDeps {
  target: BuildTarget
  /** The chosen shop's backend origin (app); null before one is chosen. */
  shopOrigin?: () => string | null
  tokens?: TokenStore | null
  fetch?: typeof globalThis.fetch
  /** Opens a downloaded file (app); a seam for the tests. */
  saveBlob?: (blob: Blob, name: string | null) => void
  /** Sends the browser to an address (a download); a seam for the tests. */
  navigate?: (href: string) => void
  /** A download elsewhere may be http on this machine (app, while developing). */
  allowLocalHttp?: boolean
}

export type Connection = ReturnType<typeof createConnection>

// A body that can be sent a second time after a refresh (never a stream)
const replayable = (body: RequestInit["body"]): boolean =>
  body === undefined ||
  body === null ||
  typeof body === "string" ||
  body instanceof FormData ||
  body instanceof Blob ||
  body instanceof URLSearchParams ||
  body instanceof ArrayBuffer

const fileName = (response: Response): string | null => {
  const header = response.headers.get("content-disposition") ?? ""
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header)
  if (!match?.[1]) {
    return null
  }
  try {
    return decodeURIComponent(match[1])
  } catch {
    return match[1]
  }
}

function defaultSaveBlob(blob: Blob, name: string | null): void {
  const href = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = href
  link.download = name ?? ""
  link.rel = "noopener"
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => {
    URL.revokeObjectURL(href)
  }, 60_000)
}

export function createConnection(deps: ConnectionDeps) {
  const call = (...args: Parameters<typeof globalThis.fetch>) =>
    (deps.fetch ?? globalThis.fetch)(...args)
  const navigate = (href: string) => {
    if (deps.navigate) {
      deps.navigate(href)
    } else {
      window.location.assign(href)
    }
  }
  const app = deps.target === "app"
  const shop = (): string | null => (app ? (deps.shopOrigin?.() ?? null) : null)

  const origin = (): string => (app ? (shop() ?? "") : window.location.origin)

  const url = (path: string | URL): URL =>
    app ? new URL(path, shop() ?? NO_SHOP) : new URL(path, window.location.origin)

  const bearer = async (): Promise<string | null> => (await deps.tokens?.accessToken()) ?? null

  /** `fetch` for the panel's API: in `web` the call as it was; in `app` to the shop, with the bearer. */
  async function apiFetch(input: string | URL, init?: RequestInit): Promise<Response> {
    if (!app) {
      return call(input, init)
    }
    const base = shop()
    if (!base) {
      // No shop chosen: the guard's "signed out", which leads to the entry screens
      return new Response(JSON.stringify({ message: "app.no_shop" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      })
    }
    const target = new URL(input, base)
    const headers = new Headers(init?.headers)
    let used: string | null = null
    if (target.origin === base && !headers.has("authorization")) {
      used = await bearer()
      if (used) {
        headers.set("authorization", `Bearer ${used}`)
      }
    }
    const send = () => call(target, { ...init, headers, credentials: "omit" })
    const response = await send()
    if (response.status !== 401 || !used || !replayable(init?.body)) {
      return response
    }
    // Ran out or rotated meanwhile: once more with the newer token, if there is one
    if (!(await deps.tokens?.afterRejected(used))) {
      return response
    }
    const next = await bearer()
    if (!next) {
      return response
    }
    headers.set("authorization", `Bearer ${next}`)
    return send()
  }

  /**
   * The bearer for a request the helpers do not send (an `XMLHttpRequest`)
   * to `target`; none in `web`, and none when `target` is not the chosen
   * shop's origin (the token never goes anywhere else).
   */
  async function authHeaders(target: URL | string): Promise<Record<string, string>> {
    const base = shop()
    if (!base) {
      return {}
    }
    let destination: URL
    try {
      destination = new URL(target, base)
    } catch {
      return {}
    }
    const token = destination.origin === base ? await bearer() : null
    return token ? { authorization: `Bearer ${token}` } : {}
  }

  /**
   * A file the API hands out (an export, a template): in `web` the browser
   * goes to it, the cookie along, as before; in `app` it is fetched with
   * the bearer and saved, or a link elsewhere (a signed storage URL) opened.
   */
  async function download(path: string | URL): Promise<void> {
    if (!app) {
      navigate(new URL(path, window.location.origin).href)
      return
    }
    const target = url(path)
    if (target.origin !== shop()) {
      // A link elsewhere (a signed storage URL) only over https, as a shop's
      // own address (app/shops.ts): never http, javascript: or a file
      if (shopOrigin(target.href, deps.allowLocalHttp ?? import.meta.env.DEV) === null) {
        throw Object.assign(new Error("download refused"), { status: 0 })
      }
      navigate(target.href)
      return
    }
    const response = await apiFetch(target)
    if (!response.ok) {
      throw Object.assign(new Error(`download ${String(response.status)}`), {
        status: response.status,
      })
    }
    ;(deps.saveBlob ?? defaultSaveBlob)(await response.blob(), fileName(response))
  }

  return { target: deps.target, origin, url, fetch: apiFetch, authHeaders, download }
}

// The shop is read once: choosing another reloads the app, so the SDK and
// this connection never disagree about where they talk to
const SHOP_AT_START = BUILD_TARGET === "app" ? selectedShop() : null
const START_ORIGIN = SHOP_AT_START ? shopOrigin(SHOP_AT_START.panel_url) : null

/** The app's session with the chosen shop; null in the web build. */
export const appTokens: TokenStore | null =
  BUILD_TARGET === "app"
    ? createTokenStore({
        store: deviceSecretStore(),
        origin: () => START_ORIGIN,
        key: () => (SHOP_AT_START ? `qticaret.app.session.${SHOP_AT_START.code}` : null),
      })
    : null

export const connection = createConnection({
  target: BUILD_TARGET,
  shopOrigin: () => START_ORIGIN,
  tokens: appTokens,
})

/** The shop chosen when the app started (app build); null in the web build or before a choice. */
export const currentAppShop = () => SHOP_AT_START

export const apiFetch = (input: string | URL, init?: RequestInit): Promise<Response> =>
  connection.fetch(input, init)
export const apiUrl = (path: string | URL): URL => connection.url(path)
/** The backend's origin for addresses shown to the person (webhook URLs, examples). */
export const apiOrigin = (): string => connection.origin()
export const openDownload = (path: string | URL): Promise<void> => connection.download(path)
export const authHeaders = (target: URL | string): Promise<Record<string, string>> =>
  connection.authHeaders(target)
