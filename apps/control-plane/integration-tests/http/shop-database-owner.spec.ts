import { randomBytes } from "node:crypto"
import { ModulesSdkUtils } from "@medusajs/framework/utils"
import { dropDatabase, ensureDatabase } from "../../src/lib/provisioning/local/database"
import { databaseUrl } from "../../src/lib/provisioning/local/database-urls"
import { PRODUCTION_ROLE_LIMITS } from "../../src/lib/provisioning/role-limits"
import {
  dropOwnerRole,
  ensureShopRoles,
  ownerRoleOf,
  withOwner,
} from "../../src/lib/provisioning/docker/shop-roles"

/**
 * A Docker shop's two roles against a real Postgres (the suite's own:
 * DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD; a superuser on CI, the
 * platform's non-superuser qt_provisioner in the F16 proof): a shop made
 * the old way (its runtime role owning everything) converges, the runtime
 * role keeps its rows and loses DDL, the owner signs in only while a
 * command holds it open, and both roles go with the shop.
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

const name = `qt_tenant_ownertest_${randomBytes(4).toString("hex")}`
const owner = ownerRoleOf(name)
const password = randomBytes(32).toString("hex")
const tenantId = "ten_01OWNERTEST"
const runtimeUrl = databaseUrl(name, password, host)
/** The owner's login into the shop's database (named after the runtime role). */
const ownerUrl = (secretValue: string) =>
  `postgres://${owner}:${encodeURIComponent(secretValue)}@${host}/${name}`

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

/** The error's SQLSTATE, or "ok". */
async function outcome(url: string, statement: string): Promise<string> {
  try {
    await withConnection(url, (sql) => sql.raw(statement))
    return "ok"
  } catch (error) {
    return (error as { code?: string }).code ?? "error"
  }
}

const ownerOf = (table: string) =>
  withConnection(runtimeUrl, async (sql) => {
    const { rows } = await sql.raw(
      "SELECT pg_get_userbyid(relowner) AS o FROM pg_class WHERE relname = ?",
      [table]
    )
    return rows[0]?.["o"]
  })

const canLogin = () =>
  withConnection(adminUrl, async (sql) => {
    const { rows } = await sql.raw("SELECT rolcanlogin FROM pg_roles WHERE rolname = ?", [owner])
    return rows[0]?.["rolcanlogin"]
  })

afterAll(async () => {
  await dropDatabase(adminUrl, name, tenantId).catch(() => undefined)
  await dropOwnerRole(adminUrl, name, tenantId).catch(() => undefined)
})

describe("a Docker shop's owner and runtime roles", () => {
  it("converges a shop whose runtime role owned everything", async () => {
    await ensureDatabase(adminUrl, name, password, tenantId, PRODUCTION_ROLE_LIMITS)
    // Yesterday's shop: its migrations ran as the runtime role
    await withConnection(runtimeUrl, async (sql) => {
      await sql.raw("CREATE TABLE old_rows (id serial PRIMARY KEY, v text)")
      await sql.raw("INSERT INTO old_rows (v) VALUES ('kept')")
    })
    // Twice, with the setup's own step between (a retried setup): the same end
    for (let i = 0; i < 2; i++) {
      expect(await ensureShopRoles(adminUrl, name, tenantId, PRODUCTION_ROLE_LIMITS)).toEqual({
        owner: i === 0,
      })
      await ensureDatabase(adminUrl, name, password, tenantId, PRODUCTION_ROLE_LIMITS)
    }
    await ensureShopRoles(adminUrl, name, tenantId, PRODUCTION_ROLE_LIMITS)
    expect(await ownerOf("old_rows")).toBe(owner)
    expect(await outcome(runtimeUrl, "INSERT INTO old_rows (v) VALUES ('new')")).toBe("ok")
    expect(await outcome(runtimeUrl, "UPDATE old_rows SET v = 'x' WHERE id = 1")).toBe("ok")
    // DDL and settings of the database are the owner's: 42501 insufficient_privilege
    for (const statement of [
      "CREATE TABLE evil (id int)",
      "ALTER TABLE old_rows ADD COLUMN x int",
      "DROP TABLE old_rows",
      "TRUNCATE old_rows",
      `ALTER DATABASE ${name} SET statement_timeout = 0`,
      `SET ROLE ${owner}`,
    ]) {
      expect([statement, await outcome(runtimeUrl, statement)]).toEqual([statement, "42501"])
    }
    // One transaction's temporary table (the search index's) stays allowed
    expect(
      await outcome(
        runtimeUrl,
        "BEGIN; CREATE TEMP TABLE t ON COMMIT DROP AS SELECT 1 AS x; COMMIT"
      )
    ).toBe("ok")
  })

  it("puts back the runtime role's own defaults, which the role may change itself", async () => {
    // Postgres 16 lets an ordinary role set its own session defaults
    expect(await outcome(runtimeUrl, `ALTER ROLE ${name} SET statement_timeout = 0`)).toBe("ok")
    expect(await outcome(runtimeUrl, `ALTER ROLE ${name} SET lock_timeout = 0`)).toBe("ok")
    const config = () =>
      withConnection(adminUrl, async (sql) => {
        const { rows } = await sql.raw("SELECT rolconfig FROM pg_roles WHERE rolname = ?", [name])
        return rows[0]?.["rolconfig"]
      })
    expect(await config()).toContain("statement_timeout=0")
    await ensureShopRoles(adminUrl, name, tenantId, PRODUCTION_ROLE_LIMITS)
    expect(await config()).toEqual([
      "statement_timeout=30000",
      "idle_in_transaction_session_timeout=60000",
    ])
  })

  it("opens the owner for one command only; what it makes the runtime role may use", async () => {
    const opened = await withOwner(adminUrl, name, tenantId, async (login) => {
      expect(await canLogin()).toBe(true)
      await withConnection(ownerUrl(login.password), async (sql) => {
        await sql.raw("CREATE TABLE later_rows (id serial PRIMARY KEY, v text)")
        await sql.raw("SELECT pg_sleep(0.1)")
      })
      return login
    })
    expect(opened.user).toBe(owner)
    expect(await outcome(runtimeUrl, "INSERT INTO later_rows (v) VALUES ('a')")).toBe("ok")
    // Closed: no login at all, whatever password (a failed sign-in is not tried here: the
    // pool would retry it until its acquire timeout; the F16 proof shows it with psql)
    expect(await canLogin()).toBe(false)
  })

  it("refuses another shop's owner and drops both roles with the shop", async () => {
    await expect(
      ensureShopRoles(adminUrl, name, "ten_01SOMEONEELSE", PRODUCTION_ROLE_LIMITS)
    ).rejects.toMatchObject({
      code: "provisioning.foreign_shop",
    })
    await dropDatabase(adminUrl, name, tenantId)
    await dropOwnerRole(adminUrl, name, tenantId)
    const left = await withConnection(adminUrl, async (sql) => {
      const { rows } = await sql.raw(
        "SELECT count(*)::int AS n FROM pg_roles WHERE rolname IN (?, ?)",
        [name, owner]
      )
      return rows[0]?.["n"]
    })
    expect(left).toBe(0)
  })
})
