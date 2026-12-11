import type { SecretStore } from "./secure-storage"

/**
 * The app's session with one shop (adr/0094 Ek 2026-12-11 §2, §3): a
 * 15-minute access token and a rotating refresh token, kept in the secure
 * store. Refreshed shortly before it runs out and after a 401, one
 * refresh at a time (the server ends the whole session when an old refresh
 * token comes back, so two refreshes in flight would sign the person out).
 */

export interface AppSession {
  access_token: string
  refresh_token: string
  /** When the access token runs out, in ms since the epoch. */
  expires_at: number
  session_id: string
  /**
   * The shop backend's origin the pair was issued by and is sent to. A
   * session read back for another origin (the shop's address changed in
   * the list) is not used: its tokens never go to an origin that did not
   * issue them.
   */
  origin: string
}

/** `POST /auth/app-session` and `POST /auth/app-refresh` answer with this. */
interface SessionAnswer {
  access_token?: unknown
  refresh_token?: unknown
  expires_in?: unknown
  session_id?: unknown
}

export interface TokenStoreDeps {
  store: SecretStore
  /** The shop's backend origin; null before a shop is chosen. */
  origin: () => string | null
  /** The secure store's key for this shop's session. */
  key: () => string | null
  fetch?: typeof globalThis.fetch
  now?: () => number
}

/** Refreshed this long before the access token's end, so a request never carries a dying one. */
export const REFRESH_AHEAD_MS = 60_000
// Without an `expires_in`, what the ADR says the access token lives
const DEFAULT_LIFETIME_S = 15 * 60

const toSession = (body: SessionAnswer, now: number, origin: string): AppSession | null => {
  const { access_token, refresh_token, session_id } = body
  if (
    typeof access_token !== "string" ||
    access_token === "" ||
    typeof refresh_token !== "string" ||
    refresh_token === ""
  ) {
    return null
  }
  const lifetime =
    typeof body.expires_in === "number" && body.expires_in > 0
      ? body.expires_in
      : DEFAULT_LIFETIME_S
  return {
    access_token,
    refresh_token,
    expires_at: now + lifetime * 1000,
    session_id: typeof session_id === "string" ? session_id : "",
    origin,
  }
}

const isSession = (value: unknown, origin: string | null): value is AppSession => {
  const session = value as Partial<AppSession> | null
  return (
    typeof session?.access_token === "string" &&
    typeof session.refresh_token === "string" &&
    typeof session.expires_at === "number" &&
    origin !== null &&
    session.origin === origin
  )
}

export type TokenStore = ReturnType<typeof createTokenStore>

export function createTokenStore(deps: TokenStoreDeps) {
  const call = (...args: Parameters<typeof globalThis.fetch>) =>
    (deps.fetch ?? globalThis.fetch)(...args)
  const now = () => (deps.now ?? Date.now)()
  // `undefined`: not read from the store yet
  let session: AppSession | null | undefined
  let refreshing: Promise<boolean> | null = null

  const load = async (): Promise<AppSession | null> => {
    if (session !== undefined) {
      // Checked on every use: never handed to an origin that did not issue it
      return session?.origin === deps.origin() ? session : null
    }
    const key = deps.key()
    const raw = key ? await deps.store.get(key) : null
    let parsed: unknown
    try {
      parsed = raw ? JSON.parse(raw) : null
    } catch {
      parsed = null
    }
    // Issued by another origin (or before sessions named theirs): signed out here
    session = isSession(parsed, deps.origin()) ? parsed : null
    return session
  }

  const save = async (next: AppSession | null): Promise<void> => {
    session = next
    const key = deps.key()
    if (!key) {
      return
    }
    if (next) {
      await deps.store.set(key, JSON.stringify(next))
    } else {
      await deps.store.remove(key)
    }
  }

  // Sent to the origin given, never to whatever `deps.origin()` reads now: a
  // session's tokens only ever go back to the origin that issued them
  const post = async (
    origin: string | null,
    path: string,
    init: { method: string; body?: string; authorization?: string }
  ): Promise<Response | null> => {
    if (!origin) {
      return null
    }
    return call(`${origin}${path}`, {
      method: init.method,
      credentials: "omit",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...(init.authorization ? { authorization: init.authorization } : {}),
      },
      ...(init.body === undefined ? {} : { body: init.body }),
    })
  }

  /** One refresh at a time; true when a new pair is in hand. */
  const refresh = (): Promise<boolean> => {
    refreshing ??= (async () => {
      const current = await load()
      if (!current) {
        return false
      }
      let response: Response | null
      try {
        response = await post(current.origin, "/auth/app-refresh", {
          method: "POST",
          body: JSON.stringify({ refresh_token: current.refresh_token }),
        })
      } catch {
        // No answer: the session may well be alive; the next request tries again
        return false
      }
      if (!response) {
        return false
      }
      if (response.status === 401 || response.status === 400 || response.status === 403) {
        // Ended, rotated past or reused (the server ended the family): sign in again
        await save(null)
        return false
      }
      const next = response.ok
        ? toSession(
            (await response.json().catch(() => ({}))) as SessionAnswer,
            now(),
            current.origin
          )
        : null
      if (!next) {
        return false
      }
      await save(next)
      return true
    })().finally(() => {
      refreshing = null
    })
    return refreshing
  }

  return {
    /** The access token for a request, refreshed first when it is about to run out; null when signed out. */
    async accessToken(): Promise<string | null> {
      if (refreshing) {
        await refreshing
      }
      const current = await load()
      if (!current) {
        return null
      }
      if (current.expires_at - now() <= REFRESH_AHEAD_MS) {
        await refresh()
        return (await load())?.access_token ?? null
      }
      return current.access_token
    },

    /**
     * A request with `used` was refused (401): true when a newer token is
     * now in hand (rotated by this call or by one already in flight).
     */
    async afterRejected(used: string): Promise<boolean> {
      if (refreshing) {
        await refreshing
      }
      const current = await load()
      if (!current) {
        return false
      }
      if (current.access_token !== used) {
        return true
      }
      return refresh()
    },

    /** Medusa's sign-in token (password and 2FA passed) traded for the app's session. */
    async open(medusaToken: string, deviceLabel: string | null): Promise<void> {
      const origin = deps.origin()
      const response = await post(origin, "/auth/app-session", {
        method: "POST",
        authorization: `Bearer ${medusaToken}`,
        body: JSON.stringify(deviceLabel ? { device_label: deviceLabel.slice(0, 60) } : {}),
      })
      const body = (response ? await response.json().catch(() => ({})) : {}) as SessionAnswer & {
        message?: unknown
        code?: unknown
      }
      const next = response?.ok && origin ? toSession(body, now(), origin) : null
      if (!next) {
        throw Object.assign(new Error(typeof body.message === "string" ? body.message : ""), {
          status: response?.status ?? 0,
          code: typeof body.code === "string" ? body.code : null,
        })
      }
      await save(next)
    },

    /** Sign out: the server ends the session (`DELETE /auth/app-session`), the device forgets it either way. */
    async end(): Promise<void> {
      try {
        const token = await this.accessToken()
        const current = await load()
        if (token && current?.access_token === token) {
          await post(current.origin, "/auth/app-session", {
            method: "DELETE",
            authorization: `Bearer ${token}`,
          })
        }
      } catch {
        // Offline or already gone: the device forgets it all the same
      } finally {
        await save(null)
      }
    },

    /** Forget without asking the server (the session is known to be over). */
    wipe: () => save(null),

    /** Read again from the store next time (another shop was chosen). */
    reset(): void {
      session = undefined
    },
  }
}
