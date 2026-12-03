/**
 * A staff sign-in's lockout per identity, across every address (adr/0091
 * Ek 2026-12-02 §4.3, docs/04): a guesser spread over many addresses, each
 * under its own rate limit, meets a lock that grows. The shop backend and
 * the control plane share the numbers, the stores and the request flow
 * (`sign-in-lock-guard.ts`); each keys the identity with its own keyed hash.
 *
 * Every attempt is counted as it starts (attempts sent at once cannot all
 * slip under the limit) and the count is cleared by a sign-in that
 * succeeds. The first `freeFailures` in the window cost nothing; each one
 * after sets a lock of the next step (1, 5, then 30 minutes, the cap).
 * While locked an attempt is refused before the password is read and
 * changes nothing: polling never extends the lock. The count and its step
 * lapse `decayMs` after the last counted attempt. Never a permanent lock.
 */

const MINUTE = 60_000
const HOUR = 60 * MINUTE

export interface SignInLockPolicy {
  /** Attempts in the window that set no lock. */
  freeFailures: number
  /** The lock each attempt past the free ones sets, in order; the last is the cap. */
  stepsMs: readonly number[]
  /** The count lapses this long after the last counted attempt. */
  decayMs: number
  /** At most one notice e-mail per identity in this time. */
  noticeEveryMs: number
}

export const SIGN_IN_LOCK_POLICY: SignInLockPolicy = Object.freeze({
  freeFailures: 10,
  stepsMs: Object.freeze([MINUTE, 5 * MINUTE, 30 * MINUTE]),
  decayMs: 24 * HOUR,
  noticeEveryMs: 24 * HOUR,
})

export interface SignInLockState {
  /** Attempts counted in the window (the one being made included). */
  failures: number
  /** When the lock ends (epoch ms); 0 for none. */
  lockedUntil: number
}

/** An attempt refused (locked), or let through with what its failure would mean. */
export type SignInAttempt =
  | { allowed: false; retryAfterMs: number }
  | {
      allowed: true
      failures: number
      /** The lock this attempt set should it fail (ms); 0 below the free attempts. */
      lockMs: number
    }

/** The lock an attempt sets given the count it makes; 0 within the free attempts. */
export function lockFor(failures: number, policy: SignInLockPolicy = SIGN_IN_LOCK_POLICY): number {
  const past = failures - policy.freeFailures
  if (past <= 0) {
    return 0
  }
  return policy.stepsMs[Math.min(past, policy.stepsMs.length) - 1] ?? 0
}

/** One attempt on a state (null: none kept, or lapsed): the new state and the answer. */
export function applyAttempt(
  state: SignInLockState | null,
  now: number,
  policy: SignInLockPolicy = SIGN_IN_LOCK_POLICY
): { state: SignInLockState | null; attempt: SignInAttempt } {
  if (state && state.lockedUntil > now) {
    // Refused attempts change nothing, the lapse included
    return { state, attempt: { allowed: false, retryAfterMs: state.lockedUntil - now } }
  }
  const failures = (state?.failures ?? 0) + 1
  const lockMs = lockFor(failures, policy)
  return {
    state: { failures, lockedUntil: lockMs > 0 ? now + lockMs : (state?.lockedUntil ?? 0) },
    attempt: { allowed: true, failures, lockMs },
  }
}

export interface SignInLockStore {
  /** Counts one attempt, or refuses it while the identity is locked; atomic per key. */
  attempt: (key: string, now: number) => Promise<SignInAttempt>
  /** Forgets the identity's count and lock; answers the count it had (0 for none). */
  clear: (key: string) => Promise<number>
  /** True for the first caller in `noticeEveryMs`: the notice e-mail goes once. */
  claimNotice: (key: string, now: number) => Promise<boolean>
}

const MAX_MEMORY_KEYS = 50_000
const EVICTION_SCAN = 1_000

/**
 * In process memory: development, tests, and the fallback while Redis is
 * down (each instance then counts on its own). Bounded: past the cap the
 * oldest key goes.
 */
export function createMemorySignInLockStore(
  policy: SignInLockPolicy = SIGN_IN_LOCK_POLICY,
  maxKeys = MAX_MEMORY_KEYS
): SignInLockStore {
  const states = new Map<string, SignInLockState & { expiresAt: number }>()
  const notices = new Map<string, number>()
  const bound = (map: Map<string, unknown>) => {
    if (map.size > maxKeys) {
      const oldest = map.keys().next()
      if (oldest.done !== true) {
        map.delete(oldest.value)
      }
    }
  }
  // A flood of other addresses must not push a lock out: the oldest unlocked
  // identity among the first few goes, else the oldest
  const boundStates = (now: number) => {
    if (states.size <= maxKeys) {
      return
    }
    let scanned = 0
    for (const [key, state] of states) {
      if (state.lockedUntil <= now || ++scanned >= EVICTION_SCAN) {
        states.delete(key)
        return
      }
    }
  }
  return {
    attempt: (key, now) => {
      const kept = states.get(key)
      const current = kept && kept.expiresAt > now ? kept : null
      const { state, attempt } = applyAttempt(current, now, policy)
      if (attempt.allowed && state) {
        states.delete(key)
        states.set(key, { ...state, expiresAt: now + policy.decayMs })
        boundStates(now)
      }
      return Promise.resolve(attempt)
    },
    clear: (key) => {
      const failures = states.get(key)?.failures ?? 0
      states.delete(key)
      return Promise.resolve(failures)
    },
    claimNotice: (key, now) => {
      const until = notices.get(key)
      if (until !== undefined && until > now) {
        return Promise.resolve(false)
      }
      notices.delete(key)
      notices.set(key, now + policy.noticeEveryMs)
      bound(notices)
      return Promise.resolve(true)
    },
  }
}

// `applyAttempt` in one step on a hash { f: count, u: locked until }: two
// instances counting at once never lose an attempt nor both miss the lock.
// ARGV: now, free attempts, decay, then the steps
const ATTEMPT_SCRIPT = `
local now = tonumber(ARGV[1])
local free = tonumber(ARGV[2])
local decay = tonumber(ARGV[3])
local steps = #ARGV - 3
local f = tonumber(redis.call("HGET", KEYS[1], "f") or "0")
local u = tonumber(redis.call("HGET", KEYS[1], "u") or "0")
if u > now then
  return { 0, u - now, f }
end
f = f + 1
local lock = 0
if f > free and steps > 0 then
  lock = tonumber(ARGV[3 + math.min(f - free, steps)])
  u = now + lock
end
redis.call("HSET", KEYS[1], "f", f, "u", u)
redis.call("PEXPIRE", KEYS[1], decay)
return { 1, lock, f }
`

// The count it had, and gone, in one step
const CLEAR_SCRIPT = `
local f = tonumber(redis.call("HGET", KEYS[1], "f") or "0")
redis.call("DEL", KEYS[1])
return f
`

/** The part of an ioredis client the store uses (see `createRedisClient`). */
export interface LockRedisClient {
  defineCommand: (name: string, definition: { numberOfKeys: number; lua: string }) => void
  set: (key: string, value: string, px: "PX", ms: number, nx: "NX") => Promise<unknown>
}

type WithScripts = LockRedisClient & {
  signInLockAttempt: (key: string, ...args: string[]) => Promise<[number, number, number]>
  signInLockClear: (key: string) => Promise<number>
}

/** Counts in Redis, shared by every instance; an error is thrown for the fallback to take over. */
export function createRedisSignInLockStore(
  redis: LockRedisClient,
  prefix: string,
  policy: SignInLockPolicy = SIGN_IN_LOCK_POLICY
): SignInLockStore {
  redis.defineCommand("signInLockAttempt", { numberOfKeys: 1, lua: ATTEMPT_SCRIPT })
  redis.defineCommand("signInLockClear", { numberOfKeys: 1, lua: CLEAR_SCRIPT })
  const client = redis as WithScripts
  const policyArgs = [policy.freeFailures, policy.decayMs, ...policy.stepsMs].map(String)
  return {
    attempt: async (key, now) => {
      const [allowed, ms, failures] = await client.signInLockAttempt(
        `${prefix}signin:lock:${key}`,
        String(now),
        ...policyArgs
      )
      return allowed === 1
        ? { allowed: true, failures, lockMs: ms }
        : { allowed: false, retryAfterMs: ms }
    },
    clear: (key) => client.signInLockClear(`${prefix}signin:lock:${key}`),
    claimNotice: async (key) =>
      (await client.set(`${prefix}signin:notice:${key}`, "1", "PX", policy.noticeEveryMs, "NX")) ===
      "OK",
  }
}

/**
 * Counts in `fallback` while `primary` fails (Redis down): the lock stays
 * per instance rather than lifting; the primary is tried again after the
 * cooldown. `onError` once per failure.
 */
export function withSignInLockFallback(
  primary: SignInLockStore,
  fallback: SignInLockStore,
  {
    cooldownMs = 30_000,
    now = Date.now,
    onError,
  }: {
    cooldownMs?: number
    now?: () => number
    onError?: (error: unknown) => void
  } = {}
): SignInLockStore {
  let skipUntil = 0
  const either =
    <A extends unknown[], R>(pick: (store: SignInLockStore) => (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (now() >= skipUntil) {
        try {
          return await pick(primary)(...args)
        } catch (error) {
          skipUntil = now() + cooldownMs
          onError?.(error)
        }
      }
      return pick(fallback)(...args)
    }
  return {
    attempt: either((store) => store.attempt),
    clear: either((store) => store.clear),
    claimNotice: either((store) => store.claimNotice),
  }
}
