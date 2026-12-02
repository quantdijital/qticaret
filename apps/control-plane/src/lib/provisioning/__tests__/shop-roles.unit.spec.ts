import { ownerDatabaseUrl } from "../docker/command-run"
import { PRODUCTION_ROLE_LIMITS } from "../role-limits"
import {
  databaseStatements,
  ensureShopRoles,
  ownerRoleOf,
  reassignStatement,
  serverStatements,
  shopDatabaseUrl,
} from "../docker/shop-roles"

const TENANT = "ten_01JQ8Z5X7K3M4N5P6Q7R8S9T0V"
const DB = "qt_tenant_s482913"
const OWNER = "qt_tenant_s482913_owner"

describe("a Docker shop's owner and runtime roles (docs/08 Rol sınırları)", () => {
  it("names the owner after the database, and refuses a name that is not a shop's", () => {
    expect(ownerRoleOf(DB)).toBe(OWNER)
    expect(() => ownerRoleOf('qt_tenant_s1"; DROP ROLE x; --')).toThrow(
      "provisioning.database_name_invalid"
    )
  })

  it("gives the database and its objects to the owner, the runtime role rows only", () => {
    const server = serverStatements(DB, OWNER, TENANT)
    expect(server).toContain(`ALTER DATABASE "${DB}" OWNER TO "${OWNER}"`)
    // Membership for samerole only: nothing of the runtime role flows to the owner
    expect(server).toContain(`GRANT "${DB}" TO "${OWNER}" WITH INHERIT FALSE, SET FALSE`)
    // No login and no password at rest, no role-level timeout for the trusted sessions
    expect(server[0]).toMatch(/NOLOGIN .*PASSWORD NULL$/)
    expect(server).toContain(`ALTER ROLE "${OWNER}" RESET ALL`)
    expect(server).toContain(`COMMENT ON ROLE "${OWNER}" IS '${TENANT}'`)
    expect(server).toContain(`GRANT CONNECT, TEMPORARY ON DATABASE "${DB}" TO "${DB}"`)

    const inside = databaseStatements(DB, OWNER)
    expect(reassignStatement(DB, OWNER)).toBe(`REASSIGN OWNED BY "${DB}" TO "${OWNER}"`)
    // Every start and command clears what a command may have set on the database
    expect(server).toContain(`ALTER DATABASE "${DB}" RESET ALL`)
    expect(inside).toContain(`REVOKE CREATE ON SCHEMA public FROM PUBLIC, "${DB}"`)
    expect(inside).toContain(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "${DB}"`
    )
    expect(inside).toContain(
      `ALTER DEFAULT PRIVILEGES FOR ROLE "${OWNER}" IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "${DB}"`
    )
    // Never TRUNCATE, REFERENCES, TRIGGER or CREATE for the runtime role
    expect(inside.join("\n")).not.toMatch(/TRUNCATE|REFERENCES|TRIGGER|GRANT CREATE/)
  })

  it("refuses a tenant id that could break out of the comment", () => {
    expect(() => serverStatements(DB, OWNER, "ten_x' ; DROP ROLE y; --")).toThrow(
      "provisioning.database_name_invalid"
    )
  })

  it("reaches the shop's database on the admin's server, and the owner directly", () => {
    expect(shopDatabaseUrl("postgres://qt_provisioner:pw@postgres:5432/postgres", DB)).toBe(
      `postgres://qt_provisioner:pw@postgres:5432/${DB}`
    )
    const stored = `postgres://${DB}:runtime-value@postgres:5432/${DB}`
    expect(ownerDatabaseUrl(stored, { user: OWNER, password: "a/b@c" }, false)).toBe(
      `postgres://${OWNER}:a%2Fb%40c@postgres:5432/${DB}?sslmode=disable`
    )
  })

  it("refuses limits it cannot vouch for before it connects anywhere", async () => {
    // No server at that address: a connection would fail with another code
    await expect(
      ensureShopRoles("postgres://qt_provisioner:pw@postgres:5432/postgres", DB, TENANT, {
        ...PRODUCTION_ROLE_LIMITS,
        statement_timeout_ms: -1,
      })
    ).rejects.toMatchObject({ code: "provisioning.role_limits_invalid" })
  })
})
