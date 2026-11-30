import { randomBytes } from "node:crypto"
import { EnvValidationError, parseEnv } from "../../env"
import { adminDisabled, databaseDriverOptions, workerMode } from "../env"

// Test-only values, generated per run so no fixed secret lives in the repo (docs/04)
const secret = () => randomBytes(24).toString("hex")
const hexKey = () => randomBytes(32).toString("hex")

const base = {
  NODE_ENV: "development",
  DATABASE_URL: "postgres://postgres:pw@localhost:55432/qticaret",
  STORE_CORS: "http://localhost:8000",
  ADMIN_CORS: "http://localhost:9000",
  AUTH_CORS: "http://localhost:9000",
  JWT_SECRET: secret(),
  COOKIE_SECRET: secret(),
  PII_ENCRYPTION_KEY: hexKey(),
  PII_HASH_KEY: hexKey(),
}

// Split processes need the Redis event bus (lib/redis/background.ts)
const redis = { REDIS_URL: "redis://localhost:56379", MEDUSA_REDIS_MODULES: "on" }

function refusal(extra: Record<string, string>): string {
  try {
    parseEnv({ ...base, ...extra })
  } catch (error) {
    expect(error).toBeInstanceOf(EnvValidationError)
    return (error as Error).message
  }
  throw new Error("expected the env to be refused")
}

describe("worker mode (MEDUSA_WORKER_MODE)", () => {
  it("is shared when unset, as Medusa's own default", () => {
    expect(workerMode(parseEnv(base))).toBe("shared")
  })

  it.each(["shared", "server", "worker"])("passes %s on", (mode) => {
    expect(workerMode(parseEnv({ ...base, ...redis, MEDUSA_WORKER_MODE: mode }))).toBe(mode)
  })

  it("refuses any other value instead of letting Medusa run neither HTTP nor jobs", () => {
    expect(refusal({ MEDUSA_WORKER_MODE: "both" })).toContain("MEDUSA_WORKER_MODE")
  })

  it("refuses a worker without the Redis event bus: the server's events would be lost", () => {
    expect(refusal({ MEDUSA_WORKER_MODE: "worker" })).toContain("MEDUSA_WORKER_MODE")
    // A Redis alone does not do on a developer's machine: the modules stay off there
    expect(
      refusal({ MEDUSA_WORKER_MODE: "worker", REDIS_URL: "redis://localhost:56379" })
    ).toContain("MEDUSA_REDIS_MODULES=on")
  })

  it("takes server locally without them, as Medusa's own CLI commands set it (db:migrate, exec)", () => {
    expect(workerMode(parseEnv({ ...base, MEDUSA_WORKER_MODE: "server" }))).toBe("server")
    expect(
      workerMode(
        parseEnv({ ...base, MEDUSA_WORKER_MODE: "server", REDIS_URL: "redis://localhost:56379" })
      )
    ).toBe("server")
  })

  it("takes the events' own Redis beside REDIS_URL only (adr/0091 Ek 2026-11-30)", () => {
    expect(
      parseEnv({ ...base, ...redis, EVENTS_REDIS_URL: "redis://events:6379" }).EVENTS_REDIS_URL
    ).toBe("redis://events:6379")
    expect(refusal({ EVENTS_REDIS_URL: "redis://events:6379" })).toContain("EVENTS_REDIS_URL")
    expect(refusal({ ...redis, EVENTS_REDIS_URL: "http://events:6379" })).toContain(
      "EVENTS_REDIS_URL"
    )
  })

  it("refuses MEDUSA_REDIS_MODULES=off once deployed, takes it locally", () => {
    expect(refusal({ NODE_ENV: "staging", MEDUSA_REDIS_MODULES: "off" })).toContain(
      "MEDUSA_REDIS_MODULES"
    )
    expect(parseEnv({ ...base, MEDUSA_REDIS_MODULES: "off" }).MEDUSA_REDIS_MODULES).toBe("off")
  })

  it("keeps Medusa's admin off in a worker, even with MEDUSA_ADMIN=on", () => {
    expect(adminDisabled(parseEnv({ ...base, MEDUSA_ADMIN: "on" }))).toBe(false)
    expect(
      adminDisabled(
        parseEnv({ ...base, ...redis, MEDUSA_ADMIN: "on", MEDUSA_WORKER_MODE: "server" })
      )
    ).toBe(false)
    expect(
      adminDisabled(
        parseEnv({ ...base, ...redis, MEDUSA_ADMIN: "on", MEDUSA_WORKER_MODE: "worker" })
      )
    ).toBe(true)
    expect(adminDisabled(parseEnv(base))).toBe(true)
  })
})

// Medusa's TLS default for the base's localhost URL (database-tls.ts)
const local = { connection: { ssl: false } }

describe("database pool (DATABASE_POOL_*)", () => {
  it("passes nothing when unset, so Medusa's own pool stays", () => {
    expect(databaseDriverOptions(parseEnv(base))).toBeUndefined()
  })

  it("passes only the settings that are set, as numbers", () => {
    expect(databaseDriverOptions(parseEnv({ ...base, DATABASE_POOL_MAX: "5" }))).toEqual({
      ...local,
      pool: { max: 5 },
    })
    expect(
      databaseDriverOptions(
        parseEnv({
          ...base,
          DATABASE_POOL_MAX: "20",
          DATABASE_POOL_MIN: "0",
          DATABASE_POOL_IDLE_TIMEOUT_MS: "30000",
        })
      )
    ).toEqual({ ...local, pool: { max: 20, min: 0, idleTimeoutMillis: 30000 } })
  })

  it("keeps Medusa's TLS default for a remote database when a pool size is set", () => {
    const remote = { ...base, DATABASE_URL: "postgres://shop:pw@pgbouncer.internal:6432/shop_a" }
    expect(databaseDriverOptions(parseEnv({ ...remote, DATABASE_POOL_MAX: "8" }))).toEqual({
      // Medusa's own default for remote hosts, copied on purpose; strict verification is a separate F16 decision.
      connection: { ssl: { rejectUnauthorized: false } }, // nosemgrep
      pool: { max: 8 },
    })
    // Still nothing at all when no pool variable is set: Medusa's own default applies
    expect(databaseDriverOptions(parseEnv(remote))).toBeUndefined()
  })

  it.each([
    ["DATABASE_POOL_MAX", "0"],
    ["DATABASE_POOL_MAX", "101"],
    ["DATABASE_POOL_MAX", "2.5"],
    ["DATABASE_POOL_MAX", "many"],
    ["DATABASE_POOL_MIN", "-1"],
    ["DATABASE_POOL_IDLE_TIMEOUT_MS", "999"],
    ["DATABASE_POOL_IDLE_TIMEOUT_MS", "3600001"],
  ])("refuses %s=%s", (name, value) => {
    expect(refusal({ [name]: value })).toContain(name)
  })

  it("refuses a min above the max the pool would get, set or Medusa's default", () => {
    expect(refusal({ DATABASE_POOL_MIN: "6", DATABASE_POOL_MAX: "5" })).toContain(
      "DATABASE_POOL_MIN"
    )
    expect(refusal({ DATABASE_POOL_MIN: "11" })).toContain("DATABASE_POOL_MIN")
    // Medusa's min is 2 when unset
    expect(refusal({ DATABASE_POOL_MAX: "1" })).toContain("DATABASE_POOL_MAX")
    expect(
      databaseDriverOptions(parseEnv({ ...base, DATABASE_POOL_MAX: "1", DATABASE_POOL_MIN: "1" }))
    ).toEqual({ ...local, pool: { max: 1, min: 1 } })
  })
})
