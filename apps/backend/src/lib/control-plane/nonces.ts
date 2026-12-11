import { MemoryNonceStore, RedisNonceStore } from "@qticaret/server-kit"
import type { NonceStore } from "@qticaret/server-kit"
import { registerProcessCache } from "../cache/process-caches"
import { parseEnv } from "../env"
import { createRedisClient, shopNamespace } from "../redis"

/**
 * The nonces of the control plane's signed requests to this shop (adr/0061
 * §3.2; the one-step sign-in, adr/0094 Ek 2026-12-11b): the shop's Redis
 * under its namespace (`SET NX EX`, shared by every instance), else this
 * process's memory (a developer's machine without Redis). A Redis error is
 * thrown by the store: the request is refused, never let through.
 */

let shared: NonceStore | undefined
// Nonces kept in process memory start afresh per spec file of a bundled test run
registerProcessCache(() => {
  shared = undefined
})

export function controlPlaneNonces(): NonceStore {
  if (shared) {
    return shared
  }
  const env = parseEnv()
  shared =
    env.REDIS_URL === undefined
      ? new MemoryNonceStore()
      : new RedisNonceStore(
          createRedisClient(env.REDIS_URL, "control_plane_nonce"),
          `qt:nonce:${shopNamespace(env)}:`
        )
  return shared
}
