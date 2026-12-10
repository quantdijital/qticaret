import { describe, expect, it } from "vitest"
import type { Me } from "@/features/auth/api"
import { standingOf } from "@/features/auth/standing"
import { activeKey, navFor } from "./navigation"

const keys = (role: Parameters<typeof navFor>[0]) =>
  navFor(role).flatMap((group) => group.items.map((item) => item.key))

describe("the control plane's menu", () => {
  it("shows the staff, the audit log and the keys to an owner only (the API decides again)", () => {
    expect(keys("owner")).toEqual(expect.arrayContaining(["dashboard", "staff", "audit", "keys"]))
    for (const role of ["operator", "finance", "readonly", null] as const) {
      expect(keys(role)).not.toContain("staff")
      expect(keys(role)).not.toContain("audit")
      expect(keys(role)).not.toContain("keys")
    }
  })

  it("groups the menu as staff think: shops, revenue, release, administration", () => {
    const groups = (role: Parameters<typeof navFor>[0]) =>
      navFor(role).map((group) => [group.key, group.items.map((item) => item.key)])
    expect(groups("owner")).toEqual([
      [null, ["dashboard"]],
      ["shops", ["shops", "support"]],
      ["revenue", ["packages", "payments", "aiOrders"]],
      ["release", ["releases"]],
      ["admin", ["staff", "audit", "keys", "aiSettings", "appearance"]],
    ])
    for (const role of ["operator", "finance", "readonly"] as const) {
      expect(groups(role)).toEqual([
        [null, ["dashboard"]],
        ["shops", ["shops", "support"]],
        ["revenue", ["packages", "payments"]],
        ["release", ["releases"]],
        ["admin", ["appearance"]],
      ])
    }
  })

  it("adds the AI credit requests and the AI settings for an owner only (adr/0085 §5)", () => {
    expect(keys("owner")).toEqual(expect.arrayContaining(["aiOrders", "aiSettings"]))
    for (const role of ["operator", "finance", "readonly", null] as const) {
      expect(keys(role)).not.toContain("aiOrders")
      expect(keys(role)).not.toContain("aiSettings")
    }
    expect(activeKey("/ai-orders")).toBe("aiOrders")
    expect(activeKey("/ai-settings")).toBe("aiSettings")
  })

  it("lights one item for a page", () => {
    expect(activeKey("/")).toBe("dashboard")
    expect(activeKey("/staff")).toBe("staff")
    expect(activeKey("/tenants")).toBe("shops")
    expect(activeKey("/tenants/ten_01")).toBe("shops")
    expect(activeKey("/support")).toBe("support")
    expect(activeKey("/packages")).toBe("packages")
    expect(activeKey("/payments")).toBe("payments")
    expect(activeKey("/releases")).toBe("releases")
    expect(activeKey("/audit-log")).toBe("audit")
    expect(activeKey("/keys")).toBe("keys")
    expect(activeKey("/account")).toBe("account")
    expect(activeKey("/appearance")).toBe("appearance")
  })
})

const me = (fields: Partial<Me>): Me => ({
  id: "user_1",
  email: "a@quant.test",
  first_name: null,
  last_name: null,
  color_mode: null,
  role: "owner",
  pending: false,
  enrol_by: null,
  enrolment_token_required: false,
  mfa: { required: true, enabled: true, passed: true },
  ...fields,
})

describe("where a signed-in member stands (the route guard)", () => {
  it("lets a granted member whose session passed 2FA through", () => {
    expect(standingOf(me({}))).toBe("through")
  })

  it("leads a new member, a reset one and one without a factor to the setup", () => {
    expect(standingOf(me({ pending: true }))).toBe("setup")
    expect(standingOf(me({ mfa: { required: true, enabled: false, passed: false } }))).toBe("setup")
  })

  it("signs a session that has not passed 2FA out, to sign in with the code", () => {
    expect(standingOf(me({ mfa: { required: true, enabled: true, passed: false } }))).toBe(
      "sign-in-again"
    )
  })
})
