import { gateRefusal } from "../gate"
import type { ChannelWork } from "../gate"

/** adr/0092 §7, §10: what a channel's work may do here and now. */
describe("channel gate", () => {
  const here = "instance-a"
  const bound = (state: string, instance: string | null = here) => ({
    state,
    bound_instance: instance,
  })

  it("runs nothing on a copy bound elsewhere", () => {
    for (const work of ["catalog", "orders", "stock", "webhook"] as ChannelWork[]) {
      expect(gateRefusal(bound("active", "instance-b"), here, work)).toBe("instance_unbound")
    }
  })

  it("lets an unbound channel read its catalogue only", () => {
    expect(gateRefusal(null, here, "catalog")).toBeNull()
    expect(gateRefusal(bound("active", null), here, "catalog")).toBeNull()
    expect(gateRefusal(bound("active", null), here, "stock")).toBe("not_connected")
    expect(gateRefusal(null, here, "orders")).toBe("not_connected")
  })

  it("keeps importing orders and telling packages while paused", () => {
    for (const state of ["paused", "paused_zero"]) {
      expect(gateRefusal(bound(state), here, "orders")).toBeNull()
      expect(gateRefusal(bound(state), here, "fulfillment")).toBeNull()
      expect(gateRefusal(bound(state), here, "webhook")).toBeNull()
      expect(gateRefusal(bound(state), here, "listings")).toBe("paused")
      expect(gateRefusal(bound(state), here, "stock")).toBe("paused")
    }
  })

  it("stops the jobs of a channel suspended for its account", () => {
    expect(gateRefusal(bound("suspended_auth"), here, "catalog")).toBe("suspended_auth")
    expect(gateRefusal(bound("suspended_auth"), here, "stock")).toBe("suspended_auth")
  })

  it("runs everything on an active channel bound here", () => {
    for (const work of ["catalog", "listings", "stock", "orders"] as ChannelWork[]) {
      expect(gateRefusal(bound("active"), here, work)).toBeNull()
    }
  })
})
