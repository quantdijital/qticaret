import { sessionRedisPrefix, shopNamespace } from "../namespace"

describe("shopNamespace", () => {
  const db = "postgres://u:p@db:5432/shop_a"

  it("is the tenant id once deployed, so the shop behind PgBouncer and a direct script meet", () => {
    const shop = { NODE_ENV: "production", TENANT_ID: "ten_01ABC" }
    expect(shopNamespace({ ...shop, DATABASE_URL: "postgres://pgbouncer:6432/shop_a" })).toBe(
      "ten_01ABC"
    )
    expect(shopNamespace({ ...shop, DATABASE_URL: db })).toBe("ten_01ABC")
    // NODE_ENV unset counts as deployed
    expect(shopNamespace({ TENANT_ID: "ten_01ABC", DATABASE_URL: db })).toBe("ten_01ABC")
  })

  it("falls back to the database's server and name without a tenant id", () => {
    expect(shopNamespace({ NODE_ENV: "production", DATABASE_URL: db })).toBe("db:5432/shop_a")
  })

  it("keeps the database name on a developer's machine and in tests, tenant id or not", () => {
    const local = { TENANT_ID: "ten_01ABC", DATABASE_URL: db }
    expect(shopNamespace({ ...local, NODE_ENV: "development" })).toBe("db:5432/shop_a")
    expect(shopNamespace({ ...local, NODE_ENV: "test" }, undefined)).toBe("db:5432/shop_a/test")
    expect(shopNamespace({ ...local, NODE_ENV: "test" }, "a1b2c3d4")).toBe(
      "db:5432/shop_a/test/a1b2c3d4"
    )
  })

  it("prefixes Medusa's session keys with the namespace only when it is the tenant id", () => {
    expect(
      sessionRedisPrefix({ NODE_ENV: "production", TENANT_ID: "ten_01ABC", DATABASE_URL: db })
    ).toBe("qt:web:ten_01ABC:")
    // Elsewhere Medusa's bare `sess:` stays, and no one is signed out
    expect(sessionRedisPrefix({ NODE_ENV: "production", DATABASE_URL: db })).toBeUndefined()
    expect(
      sessionRedisPrefix({ NODE_ENV: "development", TENANT_ID: "ten_01ABC", DATABASE_URL: db })
    ).toBeUndefined()
    expect(sessionRedisPrefix({ NODE_ENV: "test", DATABASE_URL: db })).toBeUndefined()
  })
})
