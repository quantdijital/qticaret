import { z } from "@medusajs/framework/zod"
import { ProvisioningError } from "../provisioner"
import { DIRECT_SESSION_OPTIONS } from "../role-limits"

/**
 * A shop's two database addresses (adr/0091 §5): the running shop's
 * (runtime: through the pooler once deployed) and the direct one, which
 * migrations, the closed command list and backups use (PgBouncer in
 * transaction mode breaks their session state, and a migration must not
 * wait in the pool's queue). Both carry the same role and password: the
 * store keeps one URL (`DATABASE_URL`, the direct one, as every local shop
 * always had), the runtime one is derived from it when the shop starts, so
 * nothing new is written down and switching the pooler on or off applies
 * to every shop at its next start.
 */

/** `CP_LOCAL_PG_POOLER`: a pooler on this machine, `host:port` (the compose profile's `localhost:56432`). */
export const LOCAL_POOLER_ENV = {
  // docs/08: the dev compose's PgBouncer (`--profile pgbouncer`); local shops then run
  // through it while their commands and backups still connect directly
  CP_LOCAL_PG_POOLER: z
    .string()
    .regex(/^(localhost|127\.0\.0\.1):[1-9][0-9]{0,4}$/, "must be localhost:<port>")
    .refine((value) => Number(value.split(":")[1]) <= 65_535, "must be localhost:<port>")
    .optional(),
}

/** The shop's database URL: the password escaped as a URL's user info needs. */
export function databaseUrl(name: string, password: string, host: string): string {
  return `postgres://${name}:${encodeURIComponent(password)}@${host}/${name}`
}

/**
 * The running shop's URL: the stored (direct) one, on the pooler's
 * `host:port` when one is named. Its query is dropped either way, so no
 * `options` (a session override) or other driver setting ever reaches the
 * running shop from the store.
 */
export function runtimeDatabaseUrl(stored: string, pooler: string | null): string {
  let url: URL
  try {
    url = new URL(stored)
  } catch {
    throw new ProvisioningError("provisioning.secrets_missing")
  }
  url.search = ""
  url.hash = ""
  if (pooler) {
    url.host = pooler
  }
  return url.toString()
}

// libpq's connection variables (PGOPTIONS, PGHOST, …): never in a running shop's
// environment, where they would bend its connection behind the URL's back
const LIBPQ = /^PG[A-Z]+$/

/** The env without libpq's variables. */
export function withoutLibpqEnv(env: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !LIBPQ.test(key)))
}

/** The running shop's env: the runtime URL, no libpq variable, no session override. */
export function runtimeDatabaseEnv(
  env: Record<string, string>,
  pooler: string | null
): Record<string, string> {
  const stored = env["DATABASE_URL"]
  if (!stored) {
    throw new ProvisioningError("provisioning.secrets_missing")
  }
  return { ...withoutLibpqEnv(env), DATABASE_URL: runtimeDatabaseUrl(stored, pooler) }
}

/**
 * A direct session's env (a migration, a shop command): the stored URL as
 * it is, on the database server itself, and the role's timeouts off for
 * this session only (`PGOPTIONS`, read by node-postgres and libpq alike).
 */
export function directDatabaseEnv(env: Record<string, string>): Record<string, string> {
  if (!env["DATABASE_URL"]) {
    throw new ProvisioningError("provisioning.secrets_missing")
  }
  return { ...withoutLibpqEnv(env), PGOPTIONS: DIRECT_SESSION_OPTIONS }
}
