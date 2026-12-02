import type { SignInAttempt, SignInLockPolicy, SignInLockStore } from "./sign-in-lock"
import { SIGN_IN_LOCK_POLICY } from "./sign-in-lock"

/**
 * The sign-in lockout's place in a request (adr/0091 Ek 2026-12-02 §4.3):
 * mounted on the password step (`POST /auth/user/emailpass`) after the
 * bot checks and before Medusa reads the password. A locked identity is
 * refused there (429 and `Retry-After`), whatever the password and whether
 * the address has a login at all. Otherwise the attempt is counted and the
 * answer decides: a 2xx (the password was right, with or without a 2FA
 * challenge to follow) clears the count; a 401 that set a lock is reported
 * (`onLocked`) and its owner told once a day (`notify`). Both after the
 * answer has gone, so neither changes it. A store that fails lets the
 * sign-in through, logged: the other limits still hold.
 */

/** The identity a sign-in names: the e-mail as typed, normalised, and the app's keyed hash of it. */
export interface SignInIdentity {
  /** Lower-case and trimmed; kept in memory for the notice only, never logged. */
  email: string
  /** The app's keyed hash (`hashPii`): the store's key and what logs may name. */
  key: string
}

export interface LockedEvent {
  identity: SignInIdentity
  /** How long the lock lasts (minutes, rounded up). */
  minutes: number
  failures: number
  /** When it was set (epoch ms). */
  at: number
}

export interface SignInLockGuardOptions<Req, Res> {
  /** The app's store; the request only to log what goes wrong as it does. */
  store: (req: Req) => SignInLockStore
  identity: (req: Req) => SignInIdentity | null
  /** Answers the refusal: 429, `Retry-After: seconds`, the app's key and `retry_after`. */
  refuse: (req: Req, res: Res, seconds: number) => void
  /** A failed sign-in set a lock: log and record it. */
  onLocked: (req: Req, event: LockedEvent) => void
  /** The first lock in `noticeEveryMs`: tell the login's owner, if there is one. */
  notify: (req: Req, event: LockedEvent) => void
  /** A sign-in succeeded after the identity had been locked: log and record it. */
  onUnlocked: (req: Req, identity: SignInIdentity, failures: number) => void
  onError: (req: Req, error: unknown) => void
  now?: () => number
  /** The store's policy, for telling a lock from the free attempts. */
  policy?: SignInLockPolicy
}

/** What the guard reads of a response: its status once sent. */
export interface FinishingResponse {
  statusCode: number
  once: (event: "finish" | "close", listener: () => void) => unknown
}

const normalise = (email: string) => email.trim().toLowerCase()

/** The e-mail a body names (emailpass's `email`), normalised; null when there is none. */
export function signInEmailOf(body: unknown): string | null {
  const value = (body as { email?: unknown } | null | undefined)?.email
  if (typeof value !== "string") {
    return null
  }
  const email = normalise(value)
  return email === "" ? null : email
}

export function signInLockGuard<Req, Res extends FinishingResponse>(
  options: SignInLockGuardOptions<Req, Res>
) {
  const now = options.now ?? Date.now
  const policy = options.policy ?? SIGN_IN_LOCK_POLICY
  const settle = async (
    req: Req,
    res: Res,
    identity: SignInIdentity,
    attempt: SignInAttempt,
    answered: boolean
  ) => {
    if (!attempt.allowed) {
      return
    }
    const store = options.store(req)
    if (answered && res.statusCode >= 200 && res.statusCode < 300) {
      const failures = await store.clear(identity.key)
      // The count includes this sign-in: a lock stood before it only past the free ones
      if (failures - 1 > policy.freeFailures) {
        options.onUnlocked(req, identity, failures - 1)
      }
      return
    }
    // Anything else leaves the lock this attempt set standing (Medusa's 401 for a
    // wrong password or an address without a login, a 4xx, a 5xx, a client gone
    // before the answer): reported and its owner told as for a wrong password
    if (attempt.lockMs === 0) {
      return
    }
    const at = now()
    const event = {
      identity,
      minutes: Math.ceil(attempt.lockMs / 60_000),
      failures: attempt.failures,
      at,
    }
    options.onLocked(req, event)
    if (await store.claimNotice(identity.key, at)) {
      options.notify(req, event)
    }
  }
  return async (req: Req, res: Res, next: (error?: unknown) => void): Promise<void> => {
    const identity = options.identity(req)
    if (!identity) {
      next()
      return
    }
    let attempt: SignInAttempt
    try {
      attempt = await options.store(req).attempt(identity.key, now())
    } catch (error) {
      options.onError(req, error)
      next()
      return
    }
    if (!attempt.allowed) {
      options.refuse(req, res, Math.max(1, Math.ceil(attempt.retryAfterMs / 1000)))
      return
    }
    // `finish` once the answer went out; `close` alone when the client left before it
    let settled = false
    const once = (answered: boolean) => () => {
      if (settled) {
        return
      }
      settled = true
      settle(req, res, identity, attempt, answered).catch((error: unknown) => {
        options.onError(req, error)
      })
    }
    res.once("finish", once(true))
    res.once("close", once(false))
    next()
  }
}
