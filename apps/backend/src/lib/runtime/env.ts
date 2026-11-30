import { z } from "@medusajs/framework/zod"
import { isLocalEnv } from "@qticaret/server-kit"
import { REDIS_MODULES_SWITCH, splitWithoutRedisModules } from "../redis/background"
import { type MedusaTlsDefault, medusaTlsDefault } from "./database-tls"

/**
 * How this process runs (F16): Medusa's worker mode and the database pool,
 * in the shop's env schema (lib/env.ts). Unset, everything stays Medusa's
 * default: one process doing both (`shared`) and Medusa's own pool sizes.
 * Messages name the variable, never its value.
 *
 * Medusa 2.22.7 passes only the pool's min, max, idle timeout, reap and
 * create-retry intervals on to its connection (framework
 * pg-connection-loader): a wait-for-a-connection (acquire) timeout set in
 * `databaseDriverOptions.pool` would be dropped, so there is no variable
 * for it.
 */

export const WORKER_MODES = ["shared", "server", "worker"] as const
export type WorkerMode = (typeof WORKER_MODES)[number]

// The pool when unset: Medusa's min (pg-connection-loader), knex's max
const DEFAULT_POOL_MIN = 2
const DEFAULT_POOL_MAX = 10

export const RUNTIME_ENV = {
  // shared: HTTP and background work in one process; server: HTTP only;
  // worker: subscribers, scheduled jobs and workflows only (no HTTP, no admin)
  MEDUSA_WORKER_MODE: z.enum(WORKER_MODES).optional(),
  // Medusa's event bus, workflow engine and cache on Redis (lib/redis/background.ts):
  // unset, on with REDIS_URL once deployed and off on a developer's machine
  MEDUSA_REDIS_MODULES: z.enum(REDIS_MODULES_SWITCH).optional(),
  // The event bus's, workflow engine's and cache's own Redis (adr/0091 Ek 2026-11-30:
  // one per shop); unset, REDIS_URL. Locks, sessions and limits stay on REDIS_URL
  EVENTS_REDIS_URL: z.url({ protocol: /^rediss?$/, error: "must be a redis:// URL" }).optional(),
  // Connections this process keeps open to Postgres (PgBouncer in front once deployed)
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).optional(),
  DATABASE_POOL_MIN: z.coerce.number().int().min(0).max(100).optional(),
  // How long an unused connection stays open before the pool closes it
  DATABASE_POOL_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(3_600_000).optional(),
}

interface RuntimeEnv {
  MEDUSA_WORKER_MODE?: WorkerMode | undefined
  MEDUSA_REDIS_MODULES?: (typeof REDIS_MODULES_SWITCH)[number] | undefined
  REDIS_URL?: string | undefined
  EVENTS_REDIS_URL?: string | undefined
  NODE_ENV?: string | undefined
  DATABASE_POOL_MAX?: number | undefined
  DATABASE_POOL_MIN?: number | undefined
  DATABASE_POOL_IDLE_TIMEOUT_MS?: number | undefined
}

/**
 * The pairings the schema cannot state per variable: a pool's min within its
 * max, and split processes only with the Redis event bus between them.
 */
export function checkRuntimeEnv(
  env: RuntimeEnv,
  issue: (path: string, message: string) => void
): void {
  if (splitWithoutRedisModules(env)) {
    // A server's events would never reach the worker: refuse to start
    issue(
      "MEDUSA_WORKER_MODE",
      "worker, and server once deployed, need the Redis event bus and workflow engine (REDIS_URL, and MEDUSA_REDIS_MODULES=on on a developer's machine); events would be lost"
    )
  }
  if (env.EVENTS_REDIS_URL !== undefined && env.REDIS_URL === undefined) {
    // The modules are keyed on REDIS_URL: alone, the events' Redis would be ignored
    issue("EVENTS_REDIS_URL", "needs REDIS_URL")
  }
  if (env.MEDUSA_REDIS_MODULES === "off" && !isLocalEnv(env)) {
    // Deployed, events and workflows in process memory are lost on restart
    issue("MEDUSA_REDIS_MODULES", "must not be off once deployed (development and test only)")
  }
  const min = env.DATABASE_POOL_MIN ?? DEFAULT_POOL_MIN
  const max = env.DATABASE_POOL_MAX ?? DEFAULT_POOL_MAX
  if (min > max) {
    // The pool would refuse to start; name the one that was set
    issue(
      env.DATABASE_POOL_MIN === undefined ? "DATABASE_POOL_MAX" : "DATABASE_POOL_MIN",
      "pool min must not be above its max (min 2, max 10 when unset)"
    )
  }
}

/** Medusa's `projectConfig.workerMode`; `shared` when unset, as Medusa's own default. */
export function workerMode(env: RuntimeEnv): WorkerMode {
  return env.MEDUSA_WORKER_MODE ?? "shared"
}

/** Whether Medusa's admin screens are off: always in a worker, else unless MEDUSA_ADMIN=on. */
export function adminDisabled(env: RuntimeEnv & { MEDUSA_ADMIN?: "on" | "off" | undefined }) {
  return workerMode(env) === "worker" || env.MEDUSA_ADMIN !== "on"
}

/**
 * `projectConfig.databaseDriverOptions` with the pool settings that are
 * set, or nothing: unset, Medusa's own (min 2, knex's max 10, and its TLS
 * default) stay exactly. Set, they replace Medusa's default driver options,
 * so its TLS default for the database URL goes along (database-tls.ts).
 */
export function databaseDriverOptions(
  env: RuntimeEnv & { DATABASE_URL: string }
): (MedusaTlsDefault & { pool: Record<string, number> }) | undefined {
  const pool: Record<string, number> = {}
  if (env.DATABASE_POOL_MAX !== undefined) {
    pool["max"] = env.DATABASE_POOL_MAX
  }
  if (env.DATABASE_POOL_MIN !== undefined) {
    pool["min"] = env.DATABASE_POOL_MIN
  }
  if (env.DATABASE_POOL_IDLE_TIMEOUT_MS !== undefined) {
    pool["idleTimeoutMillis"] = env.DATABASE_POOL_IDLE_TIMEOUT_MS
  }
  return Object.keys(pool).length > 0 ? { ...medusaTlsDefault(env.DATABASE_URL), pool } : undefined
}
