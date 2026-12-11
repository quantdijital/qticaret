import { describe, expect, it } from "vitest"
import { PANEL_HOME, isAppPanelPath, normalPanelPath, panelPathOf } from "./panel-path"

describe("isAppPanelPath (apps/panel-app/README.md, Push notifications)", () => {
  it.each(["/", "/orders/order_1", "/products/prod_1?tab=stock", "/notifications#top"])(
    "takes the panel path %s",
    (value) => {
      expect(isAppPanelPath(value)).toBe(true)
    }
  )

  it.each([
    ["another host", "//evil.example/orders"],
    ["a backslash host", "/\\evil.example"],
    ["a backslash anywhere", "/orders\\..\\x"],
    ["an absolute URL", "https://evil.example/"],
    ["a script URL", "javascript:alert(1)"],
    ["a custom scheme", "intent://x#Intent;end"],
    ["a data URL", "data:text/html,x"],
    ["no leading slash", "orders/1"],
    ["a tab that a parser drops", "/\t/evil.example"],
    ["a new line", "/\n/evil.example"],
    ["a space", "/ /evil.example"],
    ["an empty string", ""],
    ["a very long value", `/${"a".repeat(2048)}`],
  ])("refuses %s", (_name, value) => {
    expect(isAppPanelPath(value)).toBe(false)
  })

  it.each([null, undefined, 42, { url: "/x" }, ["/x"]])("refuses a non-string %s", (value) => {
    expect(isAppPanelPath(value)).toBe(false)
  })

  // Security review of PR #758, D1: dot segments fold into `//host` once resolved
  it.each([
    ["a dot segment", "/.//evil.example"],
    ["a parent segment", "/a/..//evil.example"],
    ["an encoded dot", "/%2e//evil.example"],
    ["an encoded parent", "/%2e%2e//evil.example"],
    ["an encoded parent in capitals", "/%2E%2E//evil.example"],
    ["encoded slashes", "/%2F%2Fevil.example"],
    ["an encoded slash in lower case", "/orders/%2fevil"],
    ["an encoded backslash", "/%5Cevil.example"],
  ])("refuses %s", (_name, value) => {
    expect(isAppPanelPath(value)).toBe(false)
    expect(normalPanelPath(value)).toBeNull()
  })
})

describe("normalPanelPath", () => {
  it.each([
    ["/orders/order_1", "/orders/order_1"],
    ["/orders?payment=paid,refunded#top", "/orders?payment=paid,refunded#top"],
    ["/products?q=b%C4%B1%C3%A7ak", "/products?q=b%C4%B1%C3%A7ak"],
    ["/a/../orders", "/orders"],
    ["/./orders/%2e/1", "/orders/1"],
    ["/orders?next=%2F%2Fx", "/orders?next=%2F%2Fx"],
  ])("gives %s as %s", (value, expected) => {
    expect(normalPanelPath(value)).toBe(expected)
  })
})

describe("panelPathOf", () => {
  it("opens the notification's own panel path", () => {
    expect(panelPathOf({ url: "/orders/order_1" })).toBe("/orders/order_1")
  })

  it("opens the panel's home for anything else", () => {
    expect(panelPathOf({ url: "https://evil.example" })).toBe(PANEL_HOME)
    expect(panelPathOf({ url: "//evil.example" })).toBe(PANEL_HOME)
    expect(panelPathOf({ url: "/a/..//evil.example" })).toBe(PANEL_HOME)
    expect(panelPathOf({ url: "/%2e%2e//evil.example" })).toBe(PANEL_HOME)
    expect(panelPathOf({})).toBe(PANEL_HOME)
    expect(panelPathOf(undefined)).toBe(PANEL_HOME)
    expect(panelPathOf("/orders")).toBe(PANEL_HOME)
  })
})
