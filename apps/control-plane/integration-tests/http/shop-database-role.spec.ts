import { randomBytes } from "node:crypto"
import { ModulesSdkUtils } from "@medusajs/framework/utils"
import { dropDatabase, ensureDatabase } from "../../src/lib/provisioning/local/database"
import { databaseUrl } from "../../src/lib/provisioning/local/database-urls"
import {
  DIRECT_SESSION_OPTIONS,
  LOCAL_ROLE_LIMITS,
  PRODUCTION_ROLE_LIMITS,
} from "../../src/lib/provisioning/role-limits"

/**
 * adr/0091 §5 against a real Postgres (the suite's own: DB_HOST, DB_PORT,
 * DB_USERNAME, DB_PASSWORD): a shop role gets its connection limit and
 * timeouts, an existing role converges to new ones, and a direct session's
 * `PGOPTIONS` turns the role's timeouts off for that session only. The
 * role and database are this file's own and dropped at its end.
 */

jest.setTimeout(60_000)

interface Sql {
  raw: (sql: string, bindings?: readonly unknown[]) => Promise<{ rows: Record<string, unknown>[] }>
  destroy: () => Promise<void>
}

const host = `${process.env["DB_HOST"] ?? "localhost"}:${process.env["DB_PORT"] ?? "5432"}`
const user = encodeURIComponent(process.env["DB_USERNAME"] ?? "postgres")
const secret = process.env["DB_PASSWORD"]
  ? `:${encodeURIComponent(process.env["DB_PASSWORD"])}`
  : ""
const adminUrl = `postgres://${user}${secret}@${host}/postgres`

const name = `qt_tenant_roletest_${randomBytes(4).toString("hex")}`
const password = randomBytes(32).toString("hex")
const tenantId = "ten_01ROLETEST"

async function withConnection<T>(url: string, work: (sql: Sql) => Promise<T>): Promise<T> {
  const sql = ModulesSdkUtils.createPgConnection({
    clientUrl: url,
    schema: "public",
    pool: { min: 0, max: 1 },
  }) as unknown as Sql
  try {
    return await work(sql)
  } finally {
    await sql.destroy()
  }
}

/** The role's limit and stored settings, as the catalogue holds them. */
const roleRow = () =>
  withConnection(adminUrl, async (sql) => {
    const { rows } = await sql.raw(
      "SELECT rolconnlimit, rolconfig FROM pg_roles WHERE rolname = ?",
      [name]
    )
    return rows[0] as { rolconnlimit: number; rolconfig: string[] | null }
  })

/**
 * The two timeouts a session as the shop's role sees, with `PGOPTIONS` as
 * given: through the environment on purpose, as the provisioner hands it to
 * a command (node-postgres reads it there). This file opens no other
 * connection meanwhile.
 */
async function sessionTimeouts(options?: string) {
  const before = process.env["PGOPTIONS"]
  if (options === undefined) {
    delete process.env["PGOPTIONS"]
  } else {
    process.env["PGOPTIONS"] = options
  }
  try {
    return await withConnection(databaseUrl(name, password, host), async (sql) => {
      const statement = (await sql.raw("SHOW statement_timeout")).rows[0]
      const idle = (await sql.raw("SHOW idle_in_transaction_session_timeout")).rows[0]
      return {
        statement: statement?.["statement_timeout"],
        idle: idle?.["idle_in_transaction_session_timeout"],
      }
    })
  } finally {
    if (before === undefined) {
      delete process.env["PGOPTIONS"]
    } else {
      process.env["PGOPTIONS"] = before
    }
  }
}

afterAll(async () => {
  await dropDatabase(adminUrl, name, tenantId)
})

describe("a shop's database role (adr/0091 §5)", () => {
  it("gets its limits, which a direct session turns off for itself only", async () => {
    expect(
      await ensureDatabase(adminUrl, name, password, tenantId, PRODUCTION_ROLE_LIMITS)
    ).toEqual({ database: true, role: true })
    expect(await roleRow()).toEqual({
      rolconnlimit: 12,
      rolconfig: ["statement_timeout=30000", "idle_in_transaction_session_timeout=60000"],
    })
    expect(await sessionTimeouts()).toEqual({ statement: "30s", idle: "1min" })
    expect(await sessionTimeouts(DIRECT_SESSION_OPTIONS)).toEqual({ statement: "0", idle: "0" })
  })

  it("converges an existing role, the same each time", async () => {
    for (let i = 0; i < 2; i++) {
      expect(await ensureDatabase(adminUrl, name, password, tenantId, LOCAL_ROLE_LIMITS)).toEqual({
        database: false,
        role: false,
      })
      expect(await roleRow()).toEqual({ rolconnlimit: 40, rolconfig: null })
    }
    expect(await sessionTimeouts()).toEqual({ statement: "0", idle: "0" })
    // Defaults the role set for itself in its own database (it owns it) are cleared
    await withConnection(databaseUrl(name, password, host), async (sql) => {
      await sql.raw(`ALTER ROLE ${name} IN DATABASE ${name} SET statement_timeout = 0`)
      await sql.raw(`ALTER DATABASE ${name} SET work_mem = '64MB'`)
    })
    await ensureDatabase(adminUrl, name, password, tenantId, PRODUCTION_ROLE_LIMITS)
    expect(await sessionTimeouts()).toEqual({ statement: "30s", idle: "1min" })
    const leftovers = await withConnection(adminUrl, async (sql) => {
      const { rows } = await sql.raw(
        "SELECT count(*)::int AS n FROM pg_db_role_setting s JOIN pg_database d ON d.oid = s.setdatabase WHERE d.datname = ?",
        [name]
      )
      return rows[0]?.["n"]
    })
    expect(leftovers).toBe(0)
    // And back: today's role (limits omitted) is the local one
    await ensureDatabase(adminUrl, name, password, tenantId, PRODUCTION_ROLE_LIMITS)
    await ensureDatabase(adminUrl, name, password, tenantId)
    expect(await roleRow()).toEqual({ rolconnlimit: 40, rolconfig: null })
  })
})
