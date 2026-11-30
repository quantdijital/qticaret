import { tenantNamespace } from "../namespace"

describe("tenantNamespace", () => {
  it("names a tenant by its database server and name", () => {
    expect(tenantNamespace("postgres://u:p@db:6432/tenant_acme")).toBe("db:6432/tenant_acme")
    expect(tenantNamespace("postgres://localhost")).toBe("localhost:5432/default")
  })

  it("names a test run apart from dev on the same database", () => {
    expect(tenantNamespace("postgres://localhost/qticaret", "test")).toBe(
      "localhost:5432/qticaret/test"
    )
    expect(tenantNamespace("postgres://localhost/qticaret", "development", "a1b2c3d4")).toBe(
      "localhost:5432/qticaret"
    )
  })

  it("gives each integration test file keys of its own, so two runs at once never share a lock", () => {
    const one = tenantNamespace("postgres://localhost/qticaret", "test", "a1b2c3d4")
    const other = tenantNamespace("postgres://localhost/qticaret", "test", "e5f6a7b8")
    expect(one).toBe("localhost:5432/qticaret/test/a1b2c3d4")
    expect(other).not.toBe(one)
  })

  it("names a tenant by its id when one is given, whatever its database URL", () => {
    expect(
      tenantNamespace("postgres://pgbouncer:6432/shop_a", "production", undefined, "ten_01ABC")
    ).toBe("ten_01ABC")
    expect(tenantNamespace("postgres://db:5432/shop_a", "production", undefined, "ten_01ABC")).toBe(
      "ten_01ABC"
    )
    expect(tenantNamespace("postgres://db/shop_a", "test", "a1b2c3d4", "ten_01ABC")).toBe(
      "ten_01ABC/test/a1b2c3d4"
    )
  })

  it("refuses an id that is empty or would bend a Redis key", () => {
    for (const id of ["", "ten 1", "ten:1", "ten/1", "ten*", "x".repeat(65)]) {
      expect(() => tenantNamespace("postgres://db/shop_a", "production", undefined, id)).toThrow(
        /tenant id/
      )
    }
  })
})
