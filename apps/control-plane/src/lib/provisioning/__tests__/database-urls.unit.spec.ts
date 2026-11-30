import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import {
  LOCAL_POOLER_ENV,
  databaseUrl,
  directDatabaseEnv,
  runtimeDatabaseEnv,
  runtimeDatabaseUrl,
} from "../local/database-urls"
import { databasePasswordOf } from "../local/env-file"
import { layoutOf } from "../local/layout"
import { LocalProvisioner } from "../local/local-provisioner"
import { isPortFree } from "../local/process"
import {
  DIRECT_SESSION_OPTIONS,
  LOCAL_ROLE_LIMITS,
  PRODUCTION_ROLE_LIMITS,
  SHOP_DATABASE_ENV,
  roleLimitsOf,
  roleSettingsSql,
} from "../role-limits"
import { generateRuntimeSecrets } from "../../vault/tenant-secrets"

jest.setTimeout(30_000)

const STORED = "postgres://qt_tenant_atolye:abc123@localhost:55432/qt_tenant_atolye"

describe("a shop's two database URLs (adr/0091 §5)", () => {
  it("escapes the password into the URL and reads it back the same", () => {
    const url = databaseUrl("qt_tenant_atolye", "p@ss:w/rd?#%", "localhost:55432")
    expect(url).toBe(
      "postgres://qt_tenant_atolye:p%40ss%3Aw%2Frd%3F%23%25@localhost:55432/qt_tenant_atolye"
    )
    expect(new URL(url).host).toBe("localhost:55432")
    expect(databasePasswordOf({ DATABASE_URL: url })).toBe("p@ss:w/rd?#%")
    // A hex password (every shop's) is written exactly as before
    expect(databaseUrl("qt_tenant_atolye", "abc123", "localhost:55432")).toBe(STORED)
  })

  it("puts the running shop on the pooler, and keeps it direct without one", () => {
    expect(runtimeDatabaseUrl(STORED, null)).toBe(STORED)
    expect(runtimeDatabaseUrl(STORED, "localhost:56432")).toBe(
      "postgres://qt_tenant_atolye:abc123@localhost:56432/qt_tenant_atolye"
    )
  })

  it("never hands the running shop a session override or a libpq variable", () => {
    const withOptions = `${STORED}?options=-c%20statement_timeout%3D0&sslmode=disable`
    expect(runtimeDatabaseUrl(withOptions, null)).toBe(STORED)
    const env = runtimeDatabaseEnv(
      { DATABASE_URL: withOptions, PGOPTIONS: "-c statement_timeout=0", PGHOST: "x", PORT: "9231" },
      "127.0.0.1:56432"
    )
    expect(env).toEqual({
      DATABASE_URL: "postgres://qt_tenant_atolye:abc123@127.0.0.1:56432/qt_tenant_atolye",
      PORT: "9231",
    })
  })

  it("gives a direct session the stored URL and the role's timeouts off", () => {
    const env = directDatabaseEnv({ DATABASE_URL: STORED, PGHOST: "elsewhere", PORT: "9231" })
    expect(env).toEqual({ DATABASE_URL: STORED, PORT: "9231", PGOPTIONS: DIRECT_SESSION_OPTIONS })
    expect(DIRECT_SESSION_OPTIONS).toBe(
      "-c statement_timeout=0 -c idle_in_transaction_session_timeout=0"
    )
    expect(() => directDatabaseEnv({})).toThrow("provisioning.secrets_missing")
    expect(() => runtimeDatabaseEnv({}, null)).toThrow("provisioning.secrets_missing")
  })

  it("takes a pooler on this machine only", () => {
    const pooler = LOCAL_POOLER_ENV.CP_LOCAL_PG_POOLER
    expect(pooler.safeParse("localhost:56432").success).toBe(true)
    expect(pooler.safeParse("127.0.0.1:6432").success).toBe(true)
    for (const bad of [
      "db.example.com:6432",
      "localhost",
      "localhost:99999",
      "localhost:56432/x",
      "a@localhost:1",
    ]) {
      expect(pooler.safeParse(bad).success).toBe(false)
    }
  })
})

describe("the shop role's limits (adr/0091 §5)", () => {
  it("keeps today's role on a developer's machine and the ADR's values once deployed", () => {
    expect(roleLimitsOf({ NODE_ENV: "development" })).toEqual(LOCAL_ROLE_LIMITS)
    expect(LOCAL_ROLE_LIMITS).toEqual({
      connection_limit: 40,
      statement_timeout_ms: 0,
      idle_in_transaction_timeout_ms: 0,
    })
    expect(roleLimitsOf({ NODE_ENV: "production" })).toEqual(PRODUCTION_ROLE_LIMITS)
    expect(PRODUCTION_ROLE_LIMITS).toEqual({
      connection_limit: 12,
      statement_timeout_ms: 30_000,
      idle_in_transaction_timeout_ms: 60_000,
    })
    expect(
      roleLimitsOf({
        NODE_ENV: "development",
        CP_SHOP_DB_CONNECTION_LIMIT: 12,
        CP_SHOP_DB_STATEMENT_TIMEOUT_MS: 30_000,
      })
    ).toEqual({
      connection_limit: 12,
      statement_timeout_ms: 30_000,
      idle_in_transaction_timeout_ms: 0,
    })
  })

  it("reads the variables as whole numbers in range", () => {
    expect(SHOP_DATABASE_ENV.CP_SHOP_DB_CONNECTION_LIMIT.parse("12")).toBe(12)
    expect(SHOP_DATABASE_ENV.CP_SHOP_DB_STATEMENT_TIMEOUT_MS.parse("0")).toBe(0)
    for (const bad of ["3", "501", "1.5", "x"]) {
      expect(SHOP_DATABASE_ENV.CP_SHOP_DB_CONNECTION_LIMIT.safeParse(bad).success).toBe(false)
    }
    expect(SHOP_DATABASE_ENV.CP_SHOP_DB_IDLE_TX_TIMEOUT_MS.safeParse("-1").success).toBe(false)
    expect(SHOP_DATABASE_ENV.CP_SHOP_DB_IDLE_TX_TIMEOUT_MS.safeParse("3600001").success).toBe(false)
  })

  it("sets every limit, and resets a timeout that is off", () => {
    expect(roleSettingsSql('"qt_tenant_atolye"', PRODUCTION_ROLE_LIMITS)).toEqual([
      'ALTER ROLE "qt_tenant_atolye" CONNECTION LIMIT 12',
      'ALTER ROLE "qt_tenant_atolye" SET statement_timeout = 30000',
      'ALTER ROLE "qt_tenant_atolye" SET idle_in_transaction_session_timeout = 60000',
    ])
    expect(roleSettingsSql('"qt_tenant_atolye"', LOCAL_ROLE_LIMITS)).toEqual([
      'ALTER ROLE "qt_tenant_atolye" CONNECTION LIMIT 40',
      'ALTER ROLE "qt_tenant_atolye" RESET statement_timeout',
      'ALTER ROLE "qt_tenant_atolye" RESET idle_in_transaction_session_timeout',
    ])
  })

  it("refuses a value that is not a whole number in range", () => {
    for (const limits of [
      { ...LOCAL_ROLE_LIMITS, connection_limit: -1 },
      { ...LOCAL_ROLE_LIMITS, connection_limit: 2.5 },
      { ...LOCAL_ROLE_LIMITS, statement_timeout_ms: Number.NaN },
      { ...LOCAL_ROLE_LIMITS, idle_in_transaction_timeout_ms: 4_000_000 },
    ]) {
      expect(() => roleSettingsSql('"qt_tenant_atolye"', limits)).toThrow(
        "provisioning.role_limits_invalid"
      )
    }
  })
})

// A stand-in for Medusa's CLI: writes the env it got, and on `start -p <port>` answers /health
const CLI = [
  "const fs = require('node:fs')",
  "const args = process.argv.slice(2)",
  "fs.writeFileSync(process.env.QT_TEST_OUT + '/' + args[0] + '.json', JSON.stringify(process.env))",
  "if (args[0] === 'start') {",
  "  require('node:http').createServer((q, s) => s.writeHead(200).end()).listen(Number(args[2]), '127.0.0.1')",
  "}",
].join("\n")

describe("which URL each use gets (adr/0091 §5)", () => {
  let root: string
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "qt-dburl-"))
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it("starts the shop on the pooler and runs its commands directly, timeouts off", async () => {
    let port = 9290
    while (port < 9299 && !(await isPortFree(port))) {
      port++
    }
    const target = { tenant_id: "ten_01ABC", slug: "atolye-bicak", port, public_keys: "k1" }
    const layout = layoutOf(target.slug, root)
    await mkdir(dirname(layout.cli), { recursive: true })
    await writeFile(layout.cli, CLI)
    for (const build of layout.builds) {
      await mkdir(build.source, { recursive: true })
      await mkdir(dirname(build.built), { recursive: true })
      await writeFile(build.built, "")
    }
    await mkdir(layout.backendModules, { recursive: true })
    const local = new LocalProvisioner({
      nodeEnv: "development",
      adminUrl: "postgres://postgres:pw@localhost:55432/postgres",
      redisUrl: null,
      mailpitUrl: null,
      controlPlaneUrl: "http://localhost:9100",
      pooler: "localhost:56432",
      root,
    })
    await local.writeRuntimeSecrets(target, generateRuntimeSecrets())
    // The test's own channel out of the fake CLI, beside the shop's real env
    const { appendFile } = await import("node:fs/promises")
    await appendFile(layout.envFile, `QT_TEST_OUT=${root}\nPGOPTIONS=-c\n`)

    await local.runTenantCommand(target, { name: "order-count" })
    const direct = JSON.parse(await readFile(join(root, "exec.json"), "utf8")) as Record<
      string,
      string
    >
    expect(new URL(direct["DATABASE_URL"] ?? "").host).toBe("localhost:55432")
    expect(direct["PGOPTIONS"]).toBe(DIRECT_SESSION_OPTIONS)

    try {
      await local.start(target)
      let started: Record<string, string> | null = null
      for (let i = 0; i < 50 && !started; i++) {
        started = await readFile(join(root, "start.json"), "utf8")
          .then((text) => JSON.parse(text) as Record<string, string>)
          .catch(() => null)
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      expect(new URL(started?.["DATABASE_URL"] ?? "").host).toBe("localhost:56432")
      expect(started?.["PGOPTIONS"]).toBeUndefined()
      expect(databasePasswordOf(started ?? {})).toBe(databasePasswordOf(direct))
    } finally {
      await local.stop(target)
    }
  })
})
