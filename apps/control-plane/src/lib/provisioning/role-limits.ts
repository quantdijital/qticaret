import { z } from "@medusajs/framework/zod"
import { isLocalEnv } from "@qticaret/server-kit"
import { ProvisioningError } from "./provisioner"

/**
 * What a shop's database role may hold (adr/0091 §5): its connection limit
 * and its role-level `statement_timeout` and
 * `idle_in_transaction_session_timeout`, so one shop cannot starve the
 * others on the shared Postgres. The timeouts are the role's defaults for
 * every session; the direct sessions (migrations, the closed command list)
 * turn them off for themselves (`DIRECT_SESSION_OPTIONS`); the running shop
 * is never given that override. They are defaults, not a fence: any session
 * may `SET` its own timeout (our code does not), and may even change its own
 * role default. Once deployed (Docker shops), the limit a shop cannot lift is
 * the watchdog on the shared Postgres (infra/docker/postgres/watchdog.sh);
 * PgBouncer's `query_timeout` only drops the client. The connection limit the role cannot change.
 *
 * Unset, a deployed control plane takes the ADR's production values; a
 * developer's machine keeps today's role (limit 40, no timeouts): a dev
 * Postgres has no neighbour to protect, and a timeout there would only end
 * a developer's long import halfway. Set the variables to try the
 * production values locally.
 */

export interface RoleLimits {
  /** `CONNECTION LIMIT`: every connection as the role, pooled and direct together. */
  connection_limit: number
  /** Milliseconds; 0: no role-level limit (the setting is reset). */
  statement_timeout_ms: number
  /** Milliseconds; 0: no role-level limit (the setting is reset). */
  idle_in_transaction_timeout_ms: number
}

/** adr/0091 §5: room for the pooler's 8 (+2 reserve) and a migration beside them. */
export const PRODUCTION_ROLE_LIMITS: Readonly<RoleLimits> = {
  connection_limit: 12,
  statement_timeout_ms: 30_000,
  idle_in_transaction_timeout_ms: 60_000,
}

/** A developer's machine: the role every local shop has had so far. */
export const LOCAL_ROLE_LIMITS: Readonly<RoleLimits> = {
  connection_limit: 40,
  statement_timeout_ms: 0,
  idle_in_transaction_timeout_ms: 0,
}

const HOUR_MS = 3_600_000
const millis = z.coerce.number().int().min(0).max(HOUR_MS)

export const SHOP_DATABASE_ENV = {
  // adr/0091 §5: each shop role's CONNECTION LIMIT (pooled and direct together)
  CP_SHOP_DB_CONNECTION_LIMIT: z.coerce.number().int().min(4).max(500).optional(),
  // The role's statement_timeout and idle_in_transaction_session_timeout in
  // milliseconds; 0 turns the role-level limit off
  CP_SHOP_DB_STATEMENT_TIMEOUT_MS: millis.optional(),
  CP_SHOP_DB_IDLE_TX_TIMEOUT_MS: millis.optional(),
}

/** The limits the control plane's env names, each unset one from its environment's defaults. */
export function roleLimitsOf(env: {
  NODE_ENV?: string | undefined
  CP_SHOP_DB_CONNECTION_LIMIT?: number | undefined
  CP_SHOP_DB_STATEMENT_TIMEOUT_MS?: number | undefined
  CP_SHOP_DB_IDLE_TX_TIMEOUT_MS?: number | undefined
}): RoleLimits {
  const base = isLocalEnv(env) ? LOCAL_ROLE_LIMITS : PRODUCTION_ROLE_LIMITS
  return {
    connection_limit: env.CP_SHOP_DB_CONNECTION_LIMIT ?? base.connection_limit,
    statement_timeout_ms: env.CP_SHOP_DB_STATEMENT_TIMEOUT_MS ?? base.statement_timeout_ms,
    idle_in_transaction_timeout_ms:
      env.CP_SHOP_DB_IDLE_TX_TIMEOUT_MS ?? base.idle_in_transaction_timeout_ms,
  }
}

const whole = (value: number, min: number, max: number) =>
  Number.isSafeInteger(value) && value >= min && value <= max

/**
 * The statements that bring a role (already made, `ident` quoted) to the
 * limits: run on every `ensureDatabase`, so an existing role converges. DDL
 * takes no bind parameters: each value is a checked integer.
 */
export function roleSettingsSql(ident: string, limits: RoleLimits): string[] {
  if (
    !whole(limits.connection_limit, 4, 500) ||
    !whole(limits.statement_timeout_ms, 0, HOUR_MS) ||
    !whole(limits.idle_in_transaction_timeout_ms, 0, HOUR_MS)
  ) {
    throw new ProvisioningError("provisioning.role_limits_invalid")
  }
  const setting = (name: string, ms: number) =>
    ms === 0
      ? `ALTER ROLE ${ident} RESET ${name}`
      : `ALTER ROLE ${ident} SET ${name} = ${String(ms)}`
  return [
    `ALTER ROLE ${ident} CONNECTION LIMIT ${String(limits.connection_limit)}`,
    setting("statement_timeout", limits.statement_timeout_ms),
    setting("idle_in_transaction_session_timeout", limits.idle_in_transaction_timeout_ms),
  ]
}

/**
 * libpq's and node-postgres's `PGOPTIONS` for a direct session (a
 * migration, a shop command): the role's timeouts off for that session
 * only (startup options outrank role settings). Never in the running
 * shop's environment, never through the pooler (PgBouncer refuses the
 * `options` startup parameter unless told to ignore it).
 */
export const DIRECT_SESSION_OPTIONS =
  "-c statement_timeout=0 -c idle_in_transaction_session_timeout=0"
