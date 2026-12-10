import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import {
  createMemorySignInLockStore,
  createRedisSignInLockStore,
  hashPii,
  parseKey,
  withSignInLockFallback,
} from "@qticaret/server-kit"
import type { SignInIdentity, SignInLockStore } from "@qticaret/server-kit"
import { registerProcessCache } from "../cache/process-caches"
import { likeLiteral } from "../db/like"
import { parseEnv } from "../env"
import { errorSummary, logger } from "../logging"
import { createRedisClient, shopNamespace } from "../redis"

/**
 * The staff sign-in lockout's state (adr/0091 Ek 2026-12-02 §4.3; policy
 * and flow in @qticaret/server-kit `sign-in-lock`): counted in the shop's
 * Redis namespace, beside the rate limits, so every instance and the
 * operator's script (`scripts/clear-sign-in-lock.ts`) meet on the same
 * keys. Process memory while Redis is down, or without one locally.
 */

let shared: SignInLockStore | undefined
// Counters kept in process memory start afresh per spec file of a bundled test run
registerProcessCache(() => {
  shared = undefined
})

export function signInLockStore(): SignInLockStore {
  if (shared) {
    return shared
  }
  const env = parseEnv()
  const memory = createMemorySignInLockStore()
  if (env.REDIS_URL === undefined) {
    shared = memory
    return shared
  }
  shared = withSignInLockFallback(
    createRedisSignInLockStore(createRedisClient(env.REDIS_URL, "sign_in_lock"), lockPrefix(env)),
    memory,
    {
      onError: (error) => {
        logger.error({ event: "auth.sign_in_lock_store_failed", err: errorSummary(error) })
      },
    }
  )
  return shared
}

// The rate limits' prefix (api/http/rate-limit.ts `rateLimitPrefix`)
const lockPrefix = (env: ReturnType<typeof parseEnv>) => `qt:rl:${shopNamespace(env)}:`

/**
 * The shop's locks in Redis only, no fallback (the operator's script): a
 * lock lifted in this process's memory would lift nothing. Null without Redis.
 */
export function sharedSignInLockStore(): {
  store: SignInLockStore
  close: () => Promise<void>
} | null {
  const env = parseEnv()
  if (env.REDIS_URL === undefined) {
    return null
  }
  const client = createRedisClient(env.REDIS_URL, "sign_in_lock")
  return {
    store: createRedisSignInLockStore(client, lockPrefix(env)),
    close: async () => {
      await client.quit()
    },
  }
}

let hashKey: Buffer | undefined

/** An e-mail as the lock keys it: a keyed hash, never the address nor a plain hash of it. */
export function signInIdentity(email: string): SignInIdentity {
  hashKey ??= parseKey(parseEnv().PII_HASH_KEY, "PII_HASH_KEY")
  const normalised = email.trim().toLowerCase()
  return { email: normalised, key: hashPii(normalised, hashKey, "sign_in_lock").slice(0, 32) }
}

/** The staff login an address belongs to: its auth identity and user; null for none. */
export async function staffLoginOf(
  container: Pick<MedusaContainer, "resolve">,
  email: string
): Promise<{ identityId: string; userId: string | null } | null> {
  const auth = container.resolve(Modules.AUTH)
  // Whatever the case the login was stored in (security review L2)
  // Medusa's filters take operators the generated types leave out
  const filter = {
    entity_id: { $ilike: likeLiteral(email) },
    provider: "emailpass",
  } as unknown as Parameters<typeof auth.listProviderIdentities>[0]
  const [login] = await auth.listProviderIdentities(filter, {
    select: ["auth_identity_id"],
    take: 1,
  })
  const identityId = login?.auth_identity_id
  if (!identityId) {
    return null
  }
  const identity = await auth.retrieveAuthIdentity(identityId, { select: ["id", "app_metadata"] })
  const userId = identity.app_metadata?.["user_id"]
  return { identityId, userId: typeof userId === "string" && userId !== "" ? userId : null }
}
