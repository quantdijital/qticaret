import { isLocalEnv } from "@qticaret/server-kit"

/**
 * Medusa's event bus, workflow engine and cache on Redis (F16, adr/0091 §5).
 * In process memory, events a `server` process emits never reach the
 * `worker`'s subscribers and long-running workflows are lost on restart;
 * on Redis both are shared by the shop's processes and survive one.
 *
 * Shops share a Redis, so nothing may use Medusa's default names: BullMQ's
 * queues (`events-queue`, `medusa-workflows`, `medusa-workflows-jobs`,
 * `workflows-cleaner`) would be consumed by every shop's worker alike. Every
 * queue therefore lives under the shop's own BullMQ prefix, and the cache
 * under its own namespace. Verified in Medusa 2.22.7's source (bullmq
 * 5.13.0), see docs/08 "Redis anahtarları":
 * - event-bus-redis: `queueOptions.prefix` and `workerOptions.prefix` (both,
 *   or the worker would listen on another queue than the one written to;
 *   default `RedisEventBusService`)
 * - workflow-engine-redis: `redis.queueOptions.prefix` and
 *   `redis.workerOptions.prefix`, which its main, job and cleaner queues all
 *   take (default `bull`)
 * - cache-redis: `namespace` (default `medusa`), every key and every
 *   invalidation SCAN under it
 * Three families have no option and keep Medusa's fixed names: the event
 * bus's `staging:<event group id>` lists, the workflow engine's
 * `dtrx:<workflow>:<transaction>` checkpoints (and their `:lock`), and its
 * `orchestrator:<workflow>` pub/sub channel. ioredis' `keyPrefix` cannot
 * cover them: BullMQ refuses a connection that has one, and the modules
 * hand one connection to both. Their ids are random (ULIDs), so shops do not
 * meet there in practice, but a per-shop Redis ACL cannot fence them.
 */

/** Whether the shop runs Medusa's Redis modules: `MEDUSA_REDIS_MODULES`. */
export const REDIS_MODULES_SWITCH = ["on", "off"] as const

export interface RedisModulesEnv {
  REDIS_URL?: string | undefined
  /**
   * The event bus's, workflow engine's and cache's own Redis (adr/0091 Ek
   * 2026-11-30: a small one per shop, as their `staging:`, `dtrx:` and
   * `orchestrator:` names take no prefix, and the cache invalidates with
   * SCAN, which shows every key name of a shared Redis whatever the
   * shop's ACL user may touch); unset, `REDIS_URL`. Locks, sessions and
   * limits stay on `REDIS_URL`.
   */
  EVENTS_REDIS_URL?: string | undefined
  NODE_ENV?: string | undefined
  MEDUSA_REDIS_MODULES?: (typeof REDIS_MODULES_SWITCH)[number] | undefined
}

// Failed event jobs keep their payload (an e-mail and a reset token in
// `auth.password_reset`) for 3 days and at most 1000 of them, then go;
// completed ones go at once (Medusa's default `removeOnComplete: true`,
// which these options merge with). Unbounded, a failing subscriber would
// keep every event it failed on in Redis forever
const FAILED_EVENTS_KEPT = { age: 3 * 24 * 60 * 60, count: 1000 }

/**
 * On with a Redis once deployed; on a developer's machine and in tests only
 * with `MEDUSA_REDIS_MODULES=on`. The dev `.env` has a Redis for sessions
 * and locks; switching its events and workflows to Redis by surprise would
 * replay queued jobs across restarts and run scheduled jobs from Redis.
 */
export function redisModulesOn(env: RedisModulesEnv): boolean {
  if (!env.REDIS_URL || env.MEDUSA_REDIS_MODULES === "off") {
    return false
  }
  return env.MEDUSA_REDIS_MODULES === "on" || !isLocalEnv(env)
}

/** The BullMQ prefix every queue of this shop lives under. */
export function bullPrefix(namespace: string): string {
  return `qt:bull:${namespace}`
}

/** The cache module's namespace: keys `qt:cache:<namespace>:<key>`. */
export function cacheNamespace(namespace: string): string {
  return `qt:cache:${namespace}`
}

/**
 * Each module's options, every name under the shop's namespace; the event
 * bus, workflow engine and cache on `eventsUrl` when given (the shop's own
 * Redis): on a shared Redis each shop has an ACL user that may not SCAN,
 * and the cache's `invalidate` (the auth module's OAuth state) is a SCAN.
 */
export function redisModuleOptions(redisUrl: string, namespace: string, eventsUrl?: string) {
  const prefix = bullPrefix(namespace)
  const events = eventsUrl ?? redisUrl
  return {
    eventBus: {
      redisUrl: events,
      queueOptions: { prefix },
      workerOptions: { prefix },
      jobOptions: { removeOnComplete: true, removeOnFail: FAILED_EVENTS_KEPT },
    },
    workflowEngine: {
      redis: { redisUrl: events, queueOptions: { prefix }, workerOptions: { prefix } },
    },
    cache: { redisUrl: events, namespace: cacheNamespace(namespace) },
  }
}

/**
 * The event bus, workflow engine and cache modules on Redis under the
 * shop's namespace, or none: Medusa's in-memory defaults stay.
 */
export function redisModules(env: RedisModulesEnv, namespace: string) {
  if (!redisModulesOn(env) || !env.REDIS_URL) {
    return []
  }
  const options = redisModuleOptions(env.REDIS_URL, namespace, env.EVENTS_REDIS_URL)
  return [
    { resolve: "@medusajs/medusa/event-bus-redis", options: options.eventBus },
    { resolve: "@medusajs/medusa/workflow-engine-redis", options: options.workflowEngine },
    { resolve: "@medusajs/medusa/cache-redis", options: options.cache },
  ]
}

/**
 * Split processes need the Redis event bus: a `server`'s events would
 * otherwise never reach the `worker`, and a worker would have nothing to run.
 * `worker` is refused everywhere. `server` only once deployed: Medusa's own
 * CLI commands (`db:migrate`, `exec`, `user`, `db:run-scripts`,
 * `db:rollback`) set MEDUSA_WORKER_MODE=server in their process before the
 * config loads, so on a developer's machine, where the modules are off by
 * default, a script and a deliberate `server` cannot be told apart. Deployed,
 * the modules are on whenever there is a Redis, scripts included.
 */
export function splitWithoutRedisModules(
  env: RedisModulesEnv & { MEDUSA_WORKER_MODE?: string | undefined }
): boolean {
  if (redisModulesOn(env)) {
    return false
  }
  const mode = env.MEDUSA_WORKER_MODE ?? "shared"
  return mode === "worker" || (mode === "server" && !isLocalEnv(env))
}
