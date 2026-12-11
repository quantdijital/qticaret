/** The panel's home, opened when a notification names no page of it. */
export const PANEL_HOME = "/"

// A longer "path" is no page of the panel
const PATH_MAX = 2048
// Where a path is resolved, as a page's own origin would be (public/sw.js)
const BASE = "https://panel.invalid"
// A slash or backslash written as `%2F`/`%5C` in the path: a router that
// decodes it reads `//host`, so it is no page of the panel
const ENCODED_SEPARATOR = /%(2f|5c)/i

/**
 * A page of this panel, as the URL parser resolves it (the normalized
 * `pathname + search + hash`), or null (apps/panel-app/README.md, "Push
 * notifications"). Taken only when it starts with a single `/`, never `//`
 * (another host), never a backslash (`/\host` reads as `//host` to a URL
 * parser), never a space or control character (a parser drops a tab or
 * new line, `/\t/host` turning into `//host`); an absolute URL (`https:`,
 * `javascript:`, any `scheme:`) never starts with `/`. Then resolved: dot
 * segments, written plainly or as `%2e`, fold away (`/.//host`,
 * `/a/..//host` and `/%2e%2e//host` all resolve to `//host`, refused), as
 * does a path that leaves the origin. An encoded slash or backslash in
 * the path is refused too (security review of PR #758, D1). The caller
 * uses the returned path, never the value it was given.
 */
export function normalPanelPath(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length > PATH_MAX ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    // eslint-disable-next-line no-control-regex -- refusing control characters is the point
    /[\s\u0000-\u001f\u007f]/.test(value)
  ) {
    return null
  }
  const pathPart = value.split(/[?#]/, 1)[0] ?? ""
  if (ENCODED_SEPARATOR.test(pathPart)) {
    return null
  }
  let url: URL
  try {
    url = new URL(value, BASE)
  } catch {
    return null
  }
  if (url.origin !== BASE || url.pathname.startsWith("//")) {
    return null
  }
  const path = `${url.pathname}${url.search}${url.hash}`
  return path.length <= PATH_MAX && !path.includes("\\") ? path : null
}

/**
 * Whether a value is a page of this panel (`normalPanelPath`). The web
 * panel's service worker taps (use-push-messages.ts), the store app's taps
 * and the sign-in's `redirect` (features/auth/login-search.ts) take the
 * same paths.
 */
export function isAppPanelPath(value: unknown): value is string {
  return normalPanelPath(value) !== null
}

/** The page a tapped notification opens: its own panel path (normalized), else the panel's home. */
export function panelPathOf(data: unknown): string {
  const url = typeof data === "object" && data !== null ? (data as { url?: unknown }).url : null
  return normalPanelPath(url) ?? PANEL_HOME
}
