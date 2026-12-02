import {
  createMemorySignInLockStore,
  createRedisClient,
  createRedisSignInLockStore,
  hashPii,
  parseKey,
  tenantNamespace,
  withSignInLockFallback,
} from "@qticaret/server-kit"
import type { SignInIdentity, SignInLockStore } from "@qticaret/server-kit"
import { parseEnv } from "../env"

/**
 * The staff sign-in lockout's state (adr/0091 Ek 2026-12-02 §4.3; policy
 * and flow in @qticaret/server-kit `sign-in-lock`), in the control plane's
 * own Redis namespace beside its rate limits: apart from every shop's.
 * Process memory while Redis is down, or without one locally.
 */

const prefixOf = (env: ReturnType<typeof parseEnv>) =>
  `qt:rl:${tenantNamespace(env.DATABASE_URL, env.NODE_ENV, process.env["QT_TEST_RUN"])}:`

let shared: SignInLockStore | undefined

export function signInLockStore(onError: (error: unknown) => void): SignInLockStore {
  if (shared) {
    return shared
  }
  const env = parseEnv()
  const memory = createMemorySignInLockStore()
  if (env.REDIS_URL === undefined) {
    shared = memory
    return shared
  }
  const client = createRedisClient(env.REDIS_URL, onError)
  shared = withSignInLockFallback(createRedisSignInLockStore(client, prefixOf(env)), memory, {
    onError,
  })
  return shared
}

/**
 * The locks in Redis only, no fallback (the operator's script): a lock
 * lifted in this process's memory would lift nothing. Null without Redis.
 */
export function redisSignInLockStore(
  onError: (error: unknown) => void
): { store: SignInLockStore; close: () => Promise<void> } | null {
  const env = parseEnv()
  if (env.REDIS_URL === undefined) {
    return null
  }
  const client = createRedisClient(env.REDIS_URL, onError)
  return {
    store: createRedisSignInLockStore(client, prefixOf(env)),
    close: async () => {
      await client.quit()
    },
  }
}

let hashKey: Buffer | undefined

/** An e-mail as the lock keys it: a keyed hash (`CP_HASH_KEY`), never the address. */
export function signInIdentity(email: string): SignInIdentity {
  hashKey ??= parseKey(parseEnv().CP_HASH_KEY, "CP_HASH_KEY")
  const normalised = email.trim().toLowerCase()
  return { email: normalised, key: hashPii(normalised, hashKey, "cp_sign_in_lock").slice(0, 32) }
}

/** "03.12.2026 14:35" in Türkiye's time, as the staff read it. */
export const istanbulDateTime = (at: number): string =>
  new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
    hour12: false,
  })
    .format(new Date(at))
    .replace(",", "")
