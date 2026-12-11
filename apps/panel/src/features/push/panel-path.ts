/** The panel's home, opened when a notification names no page of it. */
export const PANEL_HOME = "/"

// A longer "path" is no page of the panel
const PATH_MAX = 2048

/**
 * Whether a store app notification's `data.url` is a page of this panel
 * (apps/panel-app/README.md, "Push notifications"): a single leading `/`,
 * never `//` (another host), never a backslash (`/\host` reads as `//host`
 * to a URL parser), never a space or control character (a parser drops a
 * tab or new line, `/\t/host` turning into `//host`). An absolute URL
 * (`https:`, `javascript:`, any `scheme:`) never starts with `/`. The web
 * panel's service worker taps (use-push-messages.ts) and the sign-in's
 * `redirect` (features/auth/login-search.ts) take the same paths.
 */
export function isAppPanelPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= PATH_MAX &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\") &&
    // eslint-disable-next-line no-control-regex -- refusing control characters is the point
    !/[\s\u0000-\u001f\u007f]/.test(value)
  )
}

/** The page a tapped notification opens: its own panel path, else the panel's home. */
export function panelPathOf(data: unknown): string {
  const url = typeof data === "object" && data !== null ? (data as { url?: unknown }).url : null
  return isAppPanelPath(url) ? url : PANEL_HOME
}
