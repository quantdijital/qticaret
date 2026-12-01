import { randomBytes } from "node:crypto"
import { ProvisioningError } from "../provisioner"
import {
  PLAIN,
  PLAIN_ALTERABLE,
  assertPlainRole,
  found,
  mark,
  ours,
  quoted,
  withAdmin,
} from "../local/database"
import { SCRAM_VERIFIER, scramVerifier } from "../local/scram"

/**
 * A Docker shop's two database roles (docs/08 "Rol sınırları", the finding
 * "a shop lifts its own timeouts"):
 *
 * - the runtime role `qt_tenant_s<no>` (local/database.ts makes it): the
 *   running shop's login, in its store. It owns nothing: rows only (SELECT,
 *   INSERT, UPDATE, DELETE, sequences), no DDL, no `ALTER DATABASE`, member of
 *   nothing. pg_hba admits it through PgBouncer only, so a query of it is cut
 *   by PgBouncer and, on the server, by the platform's watchdog
 *   (postgres/watchdog.sh), whatever the session `SET`s;
 * - the owner role `qt_tenant_s<no>_owner`: owns the database and every
 *   object in it, so migrations and the closed command list run as it,
 *   directly, without timeouts. It has no password at rest (`NOLOGIN`):
 *   `openOwner` gives it a fresh one for one command, `closeOwner` takes
 *   it away after. That password is never written down and never reaches
 *   a running shop's container.
 *
 * The owner is a member of the runtime role (no INHERIT, no SET: nothing
 * of it is used) only so pg_hba's `samerole` admits it into the database
 * named after the runtime role; that membership also keeps it out of
 * PgBouncer (pgbouncer.get_auth answers a role that is a member of nothing).
 *
 * `ensureShopRoles` converges a shop made before this (the runtime role
 * owning everything): the owner is made, the database and every object
 * the runtime role owns are reassigned to it, and the grants follow. It
 * runs again before every start and command, so it is retry-safe.
 */

/** `qt_tenant_s<no>` → `qt_tenant_s<no>_owner`. */
export function ownerRoleOf(database: string): string {
  const owner = `${database}_owner`
  quoted(owner)
  return owner
}

/** The shop's database on the admin URL's server, the same login. */
export function shopDatabaseUrl(adminUrl: string, database: string): string {
  quoted(database)
  const url = new URL(adminUrl)
  url.pathname = `/${database}`
  return url.toString()
}

/** On the server, as the provisioner: the owner made and marked, the database given to it. */
export function serverStatements(db: string, owner: string, tenantId: string): string[] {
  const d = quoted(db)
  const o = quoted(owner)
  return [
    // No login at rest: a command's `openOwner` opens it (and a crash's leftover is closed here)
    `ALTER ROLE ${o} NOLOGIN ${PLAIN_ALTERABLE} PASSWORD NULL`,
    // The owner's sessions are the trusted, long ones: no role-level timeout
    `ALTER ROLE ${o} RESET ALL`,
    `COMMENT ON ROLE ${o} IS ${mark(tenantId)}`,
    // samerole only (see above): no privilege of the runtime role flows to it
    `GRANT ${d} TO ${o} WITH INHERIT FALSE, SET FALSE`,
    `ALTER DATABASE ${d} OWNER TO ${o}`,
    `REVOKE ALL ON DATABASE ${d} FROM PUBLIC`,
    // Temporary tables (ON COMMIT DROP) are the search index's, within one transaction
    `GRANT CONNECT, TEMPORARY ON DATABASE ${d} TO ${d}`,
  ]
}

/** In the shop's database, as the provisioner (a member of both roles). */
export function databaseStatements(db: string, owner: string): string[] {
  const d = quoted(db)
  const o = quoted(owner)
  const rows = "SELECT, INSERT, UPDATE, DELETE"
  const sequences = "USAGE, SELECT, UPDATE"
  return [
    // A shop made before the owner: its objects (tables, extensions, functions) change hands
    `REASSIGN OWNED BY ${d} TO ${o}`,
    `REVOKE CREATE ON SCHEMA public FROM PUBLIC, ${d}`,
    `GRANT USAGE ON SCHEMA public TO ${d}`,
    `GRANT ${rows} ON ALL TABLES IN SCHEMA public TO ${d}`,
    `GRANT ${sequences} ON ALL SEQUENCES IN SCHEMA public TO ${d}`,
    // What a later migration of the owner makes
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${o} IN SCHEMA public GRANT ${rows} ON TABLES TO ${d}`,
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${o} IN SCHEMA public GRANT ${sequences} ON SEQUENCES TO ${d}`,
  ]
}

/**
 * The owner role (made `NOLOGIN` when missing, another shop's refused), the
 * database and its objects in its hands, the runtime role's rights. The
 * owner's connection limit is the runtime role's (a migration's pool).
 */
export async function ensureShopRoles(
  adminUrl: string,
  database: string,
  tenantId: string,
  connectionLimit: number
): Promise<{ owner: boolean }> {
  const owner = ownerRoleOf(database)
  if (!Number.isSafeInteger(connectionLimit) || connectionLimit < 4 || connectionLimit > 500) {
    throw new ProvisioningError("provisioning.role_limits_invalid")
  }
  const made = await withAdmin(adminUrl, async (sql) => {
    const role = await found(sql, "role", owner)
    const db = await found(sql, "database", database)
    if (!ours(role, tenantId) || !db.exists || db.mark !== tenantId) {
      throw new ProvisioningError("provisioning.foreign_shop")
    }
    if (!role.exists) {
      // Marked at once: a later failure leaves a role a retry recognises as this shop's
      await sql.raw(`CREATE ROLE ${quoted(owner)} NOLOGIN ${PLAIN}`)
      await sql.raw(`COMMENT ON ROLE ${quoted(owner)} IS ${mark(tenantId)}`)
    }
    await assertPlainRole(sql, owner)
    await sql.raw(`ALTER ROLE ${quoted(owner)} CONNECTION LIMIT ${String(connectionLimit)}`)
    for (const statement of serverStatements(database, owner, tenantId)) {
      await sql.raw(statement)
    }
    return !role.exists
  })
  await withAdmin(shopDatabaseUrl(adminUrl, database), async (sql) => {
    for (const statement of databaseStatements(database, owner)) {
      await sql.raw(statement)
    }
  })
  return { owner: made }
}

/**
 * A fresh password for the owner, for one command: `LOGIN` with it. The
 * caller runs the command, then `closeOwner` whatever happened.
 */
export async function openOwner(
  adminUrl: string,
  database: string,
  tenantId: string
): Promise<{ user: string; password: string }> {
  const owner = ownerRoleOf(database)
  const password = randomBytes(32).toString("hex")
  const verifier = scramVerifier(password)
  if (!SCRAM_VERIFIER.test(verifier)) {
    throw new ProvisioningError("provisioning.database_failed")
  }
  await withAdmin(adminUrl, async (sql) => {
    const role = await found(sql, "role", owner)
    if (!role.exists || role.mark !== tenantId) {
      throw new ProvisioningError("provisioning.foreign_shop")
    }
    await sql.raw(`ALTER ROLE ${quoted(owner)} LOGIN PASSWORD '${verifier}'`)
  })
  return { user: owner, password }
}

/** The owner back to no login and no password, and any session of it ended. */
export async function closeOwner(
  adminUrl: string,
  database: string,
  tenantId: string
): Promise<void> {
  const owner = ownerRoleOf(database)
  await withAdmin(adminUrl, async (sql) => {
    const role = await found(sql, "role", owner)
    if (!role.exists) {
      return
    }
    if (role.mark !== tenantId) {
      throw new ProvisioningError("provisioning.foreign_shop")
    }
    await sql.raw(`ALTER ROLE ${quoted(owner)} NOLOGIN PASSWORD NULL`)
    await sql.raw(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = ? AND pid <> pg_backend_pid()",
      [owner]
    )
  })
}

/** `work` with the owner open (`openOwner`), closed after whatever it did. */
export async function withOwner<T>(
  adminUrl: string,
  database: string,
  tenantId: string,
  work: (owner: { user: string; password: string }) => Promise<T>
): Promise<T> {
  const owner = await openOwner(adminUrl, database, tenantId)
  try {
    return await work(owner)
  } finally {
    await closeOwner(adminUrl, database, tenantId)
  }
}

/** The owner role, after the database (it owned) is gone; only this shop's. */
export async function dropOwnerRole(
  adminUrl: string,
  database: string,
  tenantId: string
): Promise<void> {
  const owner = ownerRoleOf(database)
  await withAdmin(adminUrl, async (sql) => {
    const role = await found(sql, "role", owner)
    if (!role.exists) {
      return
    }
    if (role.mark !== tenantId) {
      throw new ProvisioningError("provisioning.foreign_shop")
    }
    await sql.raw(`DROP ROLE ${quoted(owner)}`)
  })
}

/** The roles' operations as the provisioner uses them (tests stand in for Postgres). */
export interface ShopRoles {
  ensure: typeof ensureShopRoles
  withOwner: typeof withOwner
  drop: typeof dropOwnerRole
}

export const POSTGRES_SHOP_ROLES: ShopRoles = {
  ensure: ensureShopRoles,
  withOwner,
  drop: dropOwnerRole,
}
