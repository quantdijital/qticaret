import type { StaffRole } from "../../staff/permissions"
import { devicesFor, groupOf, roleSees, visibleGroups } from "../recipients"

describe("groupOf", () => {
  it.each([
    ["orders.new_order", "orders"],
    ["orders.canceled", "orders"],
    ["returns.requested", "orders"],
    ["payments.orphan_recorded", "payments"],
    ["stock.low", "stock"],
    ["contact_message.received", "messages"],
    ["support_access.started", "system"],
    // In no group: counted as the system's
    ["booking.confirm_failed", "system"],
    ["exchange_rates.stale", "system"],
    ["", "system"],
  ])("%s → %s", (trigger, group) => {
    expect(groupOf(trigger)).toBe(group)
  })

  it("reads a row with no kind as the system's", () => {
    expect(groupOf(null)).toBe("system")
    expect(groupOf(undefined)).toBe("system")
  })
})

describe("roleSees", () => {
  it("lets the owner see every kind, an untyped row included", () => {
    expect(roleSees("owner", "webhooks.disabled")).toBe(true)
    expect(roleSees("owner", null)).toBe(true)
  })

  it("lets every role see the open alerts", () => {
    for (const role of ["admin", "operations", "readonly"] as const) {
      expect(roleSees(role, "orders.new_order")).toBe(true)
      expect(roleSees(role, "orders.canceled")).toBe(true)
      expect(roleSees(role, "returns.requested")).toBe(true)
    }
  })

  it("keeps a closed kind and an untyped row from the roles that do not see it", () => {
    expect(roleSees("readonly", "support_access.started")).toBe(false)
    expect(roleSees("operations", "integration_credentials.changed")).toBe(false)
    expect(roleSees("readonly", null)).toBe(false)
    expect(roleSees(null, "orders.new_order")).toBe(false)
  })
})

describe("visibleGroups", () => {
  it("gives the owner every group and a member without a role none", () => {
    expect(visibleGroups("owner")).toEqual([
      "orders",
      "wholesale",
      "payments",
      "stock",
      "invoices",
      "messages",
      "system",
      "marketplaces",
    ])
    expect(visibleGroups(null)).toEqual([])
  })

  it("gives read-only staff the groups of the alerts open to all", () => {
    const groups = visibleGroups("readonly")
    expect(groups).toEqual(expect.arrayContaining(["orders", "payments", "stock", "messages"]))
  })
})

describe("devicesFor", () => {
  const roles = new Map<string, StaffRole>([
    ["user_owner", "owner"],
    ["user_ops", "operations"],
    ["user_ro", "readonly"],
  ])
  const devices = [
    { id: "dev_owner", user_id: "user_owner", groups: ["orders", "system"] },
    { id: "dev_ops", user_id: "user_ops", groups: ["orders"] },
    { id: "dev_ops_quiet", user_id: "user_ops", groups: ["stock"] },
    { id: "dev_ro", user_id: "user_ro", groups: ["orders", "system"] },
    // Taken off the team: no role
    { id: "dev_gone", user_id: "user_gone", groups: ["orders", "system"] },
  ]
  const ids = (alert: { trigger_type: string | null; receiver_id: string | null }) =>
    devicesFor(alert, devices, roles, null).map((device) => device.id)

  it("sends an open alert to every member's devices with its group on", () => {
    expect(ids({ trigger_type: "orders.new_order", receiver_id: null })).toEqual([
      "dev_owner",
      "dev_ops",
      "dev_ro",
    ])
  })

  it("keeps a closed alert to the roles that see it", () => {
    expect(ids({ trigger_type: "support_access.started", receiver_id: null })).toEqual([
      "dev_owner",
    ])
  })

  it("sends an alert with a receiver to that member alone", () => {
    expect(ids({ trigger_type: "ai.action_ran", receiver_id: "user_ro" })).toEqual(["dev_ro"])
    expect(ids({ trigger_type: "orders.new_order", receiver_id: "user_ops" })).toEqual(["dev_ops"])
  })

  it("sends nothing to a member without a role, even as the receiver", () => {
    expect(ids({ trigger_type: "orders.new_order", receiver_id: "user_gone" })).toEqual([])
  })

  it("reads a kind in no group as the system's", () => {
    expect(ids({ trigger_type: "booking.confirm_failed", receiver_id: null })).toEqual([
      "dev_owner",
      "dev_ro",
    ])
  })

  // Security review B2 (PR #731)
  describe("when the shop requires staff 2FA", () => {
    const open = { trigger_type: "orders.new_order", receiver_id: null }

    it("sends only to members who have set it up", () => {
      expect(
        devicesFor(open, devices, roles, new Set(["user_owner", "user_ro"])).map((d) => d.id)
      ).toEqual(["dev_owner", "dev_ro"])
    })

    it("sends nothing to a member without it, even as the receiver", () => {
      expect(
        devicesFor({ ...open, receiver_id: "user_ops" }, devices, roles, new Set(["user_owner"]))
      ).toEqual([])
    })

    it("sends nothing at all while no one has set it up", () => {
      expect(devicesFor(open, devices, roles, new Set())).toEqual([])
    })
  })
})
