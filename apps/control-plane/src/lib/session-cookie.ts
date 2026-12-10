import { sessionCookieName } from "@qticaret/server-kit"

/**
 * The staff session cookie's name (adr/0061 Ek C6). Not Medusa's default
 * `connect.sid`: a browser keeps cookies per host, not per port, so on one
 * machine the shop's panel (localhost:5173, backend :9000) and this one
 * (localhost:5174, control plane :9100) would each overwrite the other's
 * session at every sign-in. Its own name keeps both open side by side.
 * Deployed it is `__Host-qt_cp.sid` (adr/0091 Ek 2026-12-02 §4.1): the
 * panels are sibling subdomains, and no sibling can plant a `__Host-`
 * cookie. medusa-config names it; everything reading it by name asks here.
 */
export const SESSION_COOKIE_BASE = "qt_cp.sid"

export const sessionCookie = (env: { NODE_ENV?: string | undefined } = process.env): string =>
  sessionCookieName(SESSION_COOKIE_BASE, env)
