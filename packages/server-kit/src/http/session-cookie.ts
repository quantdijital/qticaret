import { EnvValidationError, isLocalEnv } from "../env"

/**
 * The staff session cookie's name and the rules it must keep (adr/0091 Ek
 * 2026-12-02 §4.1, §7). Every panel, the control plane's panel and the
 * fallback storefronts are sibling subdomains of one registrable domain, so
 * a sibling could write a cookie for the whole domain and plant a session
 * id (cookie tossing, session fixation). A browser takes a `__Host-` cookie
 * only from its own host, over HTTPS, with `Path=/` and no `Domain`: no
 * sibling can set it. Deployed, the session cookie carries the prefix; on a
 * developer's machine and in tests (plain http) it keeps its plain name.
 */

export const HOST_COOKIE_PREFIX = "__Host-"

/** The session cookie's name for this environment: `__Host-<base>` once deployed. */
export function sessionCookieName(
  base: string,
  env: { NODE_ENV?: string | undefined } = process.env
): string {
  return isLocalEnv(env) ? base : `${HOST_COOKIE_PREFIX}${base}`
}

export interface SessionCookieConfig {
  cookieOptions?: { secure?: boolean; domain?: string; path?: string } | undefined
  sessionOptions?: { name?: string } | undefined
}

/**
 * Why a deployed session cookie would break the `__Host-` rules, by the
 * setting at fault; null when it keeps them (or when local). A browser
 * drops a `__Host-` cookie that breaks them, so every sign-in would fail
 * without a word: the process is stopped at boot instead.
 */
export function sessionCookieProblem(
  env: { NODE_ENV?: string | undefined },
  config: SessionCookieConfig
): string | null {
  if (isLocalEnv(env)) {
    return null
  }
  const name = config.sessionOptions?.name
  const cookie = config.cookieOptions ?? {}
  if (!name?.startsWith(HOST_COOKIE_PREFIX)) {
    return `projectConfig.sessionOptions.name must start with ${HOST_COOKIE_PREFIX} when deployed`
  }
  if (cookie.secure !== true) {
    return `projectConfig.cookieOptions.secure must be true for a ${HOST_COOKIE_PREFIX} cookie`
  }
  if (cookie.domain !== undefined) {
    return `projectConfig.cookieOptions.domain must not be set for a ${HOST_COOKIE_PREFIX} cookie`
  }
  if (cookie.path !== undefined && cookie.path !== "/") {
    return `projectConfig.cookieOptions.path must be "/" for a ${HOST_COOKIE_PREFIX} cookie`
  }
  return null
}

/** Stops the boot when the deployed session cookie would break the `__Host-` rules. */
export function assertSessionCookie(
  env: { NODE_ENV?: string | undefined },
  config: SessionCookieConfig
): void {
  const problem = sessionCookieProblem(env, config)
  if (problem) {
    throw new EnvValidationError(`Invalid session cookie settings:\n  - ${problem}`)
  }
}

interface RegenerableSession {
  regenerate?: (callback: (error?: unknown) => void) => void
}

/**
 * Gives the request's session a new id (express-session `regenerate`): the
 * old one is destroyed in the store, the request carries a fresh, empty
 * session whose cookie the answer sets. False when the request has no
 * session to renew.
 */
export function regenerateSession(req: { session?: RegenerableSession | null }): Promise<boolean> {
  const session = req.session
  if (!session?.regenerate) {
    return Promise.resolve(false)
  }
  return new Promise((resolve, reject) => {
    session.regenerate?.((error) => {
      if (error) {
        reject(error instanceof Error ? error : new Error("session_regenerate"))
      } else {
        resolve(true)
      }
    })
  })
}
