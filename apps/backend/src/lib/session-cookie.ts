import { sessionCookieName } from "@qticaret/server-kit"

/**
 * The shop backend's session cookie (adr/0091 Ek 2026-12-02 §4.1): Medusa's
 * `connect.sid` on a developer's machine and in tests, `__Host-connect.sid`
 * once deployed, so no sibling subdomain can plant one. medusa-config names
 * it; everything that reads the cookie by name (CSRF, tests) asks here.
 */
export const SESSION_COOKIE_BASE = "connect.sid"

export const sessionCookie = (env: { NODE_ENV?: string | undefined } = process.env): string =>
  sessionCookieName(SESSION_COOKIE_BASE, env)
