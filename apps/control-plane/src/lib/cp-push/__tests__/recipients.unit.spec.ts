import { CP_ROUTES } from "../../staff/route-table"
import { CP_PUSH_GROUPS, GROUP_SOURCE, roleSees, visibleGroups } from "../groups"
import { devicesFor } from "../recipients"
import type { MemberStanding } from "../recipients"

describe("the push groups follow the route table (adr/0094 Ek 2026-12-11)", () => {
  it.each(CP_PUSH_GROUPS.map((group) => [group]))("names a listed GET route for %s", (group) => {
    expect(
      CP_ROUTES.some((rule) => rule.method === "GET" && rule.path === GROUP_SOURCE[group])
    ).toBe(true)
  })

  it("gives each role what its pages show", () => {
    expect(visibleGroups("owner")).toEqual(["operations", "health", "billing", "support"])
    expect(visibleGroups("operator")).toEqual(["operations", "health", "billing", "support"])
    // The shops' setup runs are the owner's and the operator's (route-table-provisioning.ts)
    expect(visibleGroups("finance")).toEqual(["health", "billing", "support"])
    expect(visibleGroups("readonly")).toEqual(["health", "billing", "support"])
    expect(visibleGroups(null)).toEqual([])
  })

  it("never lets a role without the page see it", () => {
    expect(roleSees("finance", "operations")).toBe(false)
    expect(roleSees("readonly", "operations")).toBe(false)
    expect(roleSees(null, "health")).toBe(false)
  })
})

describe("devicesFor", () => {
  const member = (role: MemberStanding["role"], extra: Partial<MemberStanding> = {}) => ({
    role,
    active: true,
    pending: false,
    ...extra,
  })
  const members = new Map<string, MemberStanding>([
    ["user_owner", member("owner")],
    ["user_fin", member("finance")],
    ["user_gone", member("operator", { active: false })],
    ["user_new", member("operator", { pending: true })],
  ])
  const all = [...CP_PUSH_GROUPS]
  const devices = [
    { id: "d1", user_id: "user_owner", groups: all },
    { id: "d2", user_id: "user_owner", groups: ["billing"] },
    // A finance member's device that somehow holds a group the role may not read
    { id: "d3", user_id: "user_fin", groups: all },
    { id: "d4", user_id: "user_gone", groups: all },
    { id: "d5", user_id: "user_new", groups: all },
    { id: "d6", user_id: "user_unknown", groups: all },
  ]

  it("reaches the devices with the group on, of members whose role reads it", () => {
    expect(devicesFor("billing", devices, members).map((d) => d.id)).toEqual(["d1", "d2", "d3"])
    expect(devicesFor("operations", devices, members).map((d) => d.id)).toEqual(["d1"])
  })

  it("skips deactivated, pending and unknown members", () => {
    const ids = devicesFor("health", devices, members).map((d) => d.id)
    expect(ids).not.toContain("d4")
    expect(ids).not.toContain("d5")
    expect(ids).not.toContain("d6")
  })
})
