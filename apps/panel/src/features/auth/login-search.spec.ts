import { describe, expect, it } from "vitest"
import { loginSearchSchema } from "./login-search"

const redirectOf = (redirect: unknown) => loginSearchSchema.parse({ redirect }).redirect

describe("loginSearchSchema", () => {
  it.each([
    "/",
    "/orders/order_1",
    "/products?q=b%C4%B1%C3%A7ak&page=2",
    "/orders?payment=paid,refunded",
  ])("keeps the panel path %s", (value) => {
    expect(redirectOf(value)).toBe(value)
  })

  it.each([
    "//evil.example/x",
    "/\\evil.example",
    "https://evil.example/",
    "javascript:alert(1)",
    "orders",
    "/\t/evil.example",
    "/\n/evil.example",
    "/ /evil.example",
    `/${"a".repeat(2048)}`,
    "",
    "/.//evil.example",
    "/a/..//evil.example",
    "/%2e//evil.example",
    "/%2e%2e//evil.example",
    "/%2F%2Fevil.example",
  ])("drops %j", (value) => {
    expect(redirectOf(value)).toBeUndefined()
  })

  it("keeps the resolved path, never the value as written", () => {
    expect(redirectOf("/a/../orders")).toBe("/orders")
  })

  it("drops a non-string and takes no redirect at all", () => {
    expect(redirectOf(42)).toBeUndefined()
    expect(loginSearchSchema.parse({})).toEqual({})
  })
})
