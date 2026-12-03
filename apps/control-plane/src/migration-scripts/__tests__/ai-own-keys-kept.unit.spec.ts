import { platformFlags } from "@qticaret/types/control-plane"
import { PLANS_MODULE } from "../../modules/plans"
import { CP_AUDIT_MODULE } from "../../modules/cp-audit"
import { TENANTS_MODULE } from "../../modules/tenants"
import {
  OWN_KEYS_FLAG,
  OWN_KEYS_KEPT_REASON,
  keepOwnKeys,
  shopsKeepingOwnKeys,
} from "../ai-own-keys-kept"

interface Override {
  key: string
  expires_at: Date | null
}

const NOW = new Date("2026-12-03T12:00:00Z")

function fleet(input: {
  tenants: string[]
  plans: [string, string][]
  packages: { id: string; features: Record<string, boolean> }[]
  overrides: Record<string, Override[]>
}) {
  const calls: string[] = []
  const set = jest.fn((tenantId: string) => {
    calls.push(`set:${tenantId}`)
    return Promise.resolve({ before: null })
  })
  const record = jest.fn((entry: { resource_id: string }) => {
    calls.push(`audit:${entry.resource_id}`)
    return Promise.resolve({})
  })
  const packages = jest.fn((filter: { id?: string[] }) =>
    Promise.resolve(input.packages.filter((each) => filter.id?.includes(each.id)))
  )
  const plans = {
    plansOf: jest.fn().mockResolvedValue(new Map(input.plans)),
    packages,
    featureOverridesOf: jest.fn((id: string) => Promise.resolve(input.overrides[id] ?? [])),
    setFeatureOverride: set,
  }
  const tenants = {
    listTenants: jest.fn((_filter: unknown, config: { skip: number; take: number }) =>
      Promise.resolve(
        input.tenants.slice(config.skip, config.skip + config.take).map((id) => ({ id }))
      )
    ),
  }
  const container = {
    resolve: (key: string) =>
      key === PLANS_MODULE
        ? plans
        : key === CP_AUDIT_MODULE
          ? { record }
          : key === TENANTS_MODULE
            ? tenants
            : null,
  }
  return { container, set, record, calls, plans, packages }
}

describe("own AI keys kept for the shops that had them (adr/0085 Ek 2026-12-03)", () => {
  it("the shared list: own keys a privilege, the platform's credits the default", () => {
    const flags = platformFlags("production")
    expect(flags.find((flag) => flag.key === OWN_KEYS_FLAG)?.default).toBe(false)
    expect(flags.find((flag) => flag.key === "ai.platform_credits")?.default).toBe(true)
  })

  it("keeps only the shops that had them through the old default", () => {
    const found = shopsKeepingOwnKeys({
      tenants: [
        "t_default",
        "t_package_off",
        "t_package_on",
        "t_exception",
        "t_unknown_package",
        "t_no_package",
      ],
      plans: new Map([
        ["t_default", "p_plain"],
        ["t_package_off", "p_off"],
        ["t_package_on", "p_on"],
        ["t_exception", "p_plain"],
        ["t_unknown_package", "p_gone"],
      ]),
      packageFeatures: new Map<string, Record<string, boolean>>([
        ["p_plain", { "catalog.product_videos": true }],
        ["p_off", { [OWN_KEYS_FLAG]: false }],
        ["p_on", { [OWN_KEYS_FLAG]: true }],
      ]),
      overridden: new Set(["t_exception"]),
    })
    // A package that names the flag keeps its word; a shop's own exception stays as it is;
    // a shop on no package had the default; a package that cannot be read widens nothing
    expect(found).toEqual({
      kept: ["t_default", "t_no_package"],
      unknownPackage: ["t_unknown_package"],
    })
  })

  it("writes one exception per kept shop, audited first, expired exceptions replaced", async () => {
    const { container, set, record, calls } = fleet({
      tenants: ["t_a", "t_b", "t_c", "t_d", "t_e"],
      plans: [
        ["t_a", "p1"],
        ["t_b", "p1"],
        ["t_c", "p1"],
        ["t_d", "p1"],
      ],
      packages: [{ id: "p1", features: {} }],
      overrides: {
        t_b: [{ key: OWN_KEYS_FLAG, expires_at: null }],
        // Expired: the shop had fallen back to the old default (on), so it is kept too
        t_c: [{ key: OWN_KEYS_FLAG, expires_at: new Date("2026-11-01T00:00:00Z") }],
        t_d: [{ key: OWN_KEYS_FLAG, expires_at: new Date("2027-01-01T00:00:00Z") }],
      },
    })

    expect(await keepOwnKeys(container as never, NOW)).toEqual({
      kept: ["t_a", "t_c", "t_e"],
      unknownPackage: [],
    })
    expect(set).toHaveBeenCalledTimes(3)
    expect(set).toHaveBeenCalledWith(
      "t_a",
      OWN_KEYS_FLAG,
      expect.objectContaining({ enabled: true, expires_at: null, reason: OWN_KEYS_KEPT_REASON })
    )
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "system", resource_id: "t_a", actor_type: "system" })
    )
    // The shop on no package: from the default
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        resource_id: "t_e",
        changes: { feature_override: { key: OWN_KEYS_FLAG, from: "default", to: true } },
      })
    )
    expect(calls).toEqual(["audit:t_a", "set:t_a", "audit:t_c", "set:t_c", "audit:t_e", "set:t_e"])
  })

  it("leaves a shop whose exception an operator wrote meanwhile", async () => {
    const overrides: Record<string, Override[]> = {}
    const { container, set, plans } = fleet({
      tenants: ["t_a"],
      plans: [],
      packages: [],
      overrides,
    })
    // First read: none; the read just before writing: the operator's own exception
    plans.featureOverridesOf
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ key: OWN_KEYS_FLAG, expires_at: null }])
    expect((await keepOwnKeys(container as never, NOW)).kept).toEqual([])
    expect(set).not.toHaveBeenCalled()
  })

  it("reads every shop and every package page by page, past 200", async () => {
    const tenants = Array.from({ length: 450 }, (_, n) => `t_${String(n).padStart(3, "0")}`)
    const packages = Array.from({ length: 250 }, (_, n) => ({ id: `p_${String(n)}`, features: {} }))
    const { container, packages: read } = fleet({
      tenants,
      plans: tenants.map((id, n): [string, string] => [id, `p_${String(n % 250)}`]),
      packages,
      overrides: {},
    })
    const done = await keepOwnKeys(container as never, NOW)
    expect(done.kept).toHaveLength(450)
    expect(done.unknownPackage).toEqual([])
    expect(read).toHaveBeenCalledTimes(2)
  })

  it("names the shops on a package it cannot read and writes nothing for them", async () => {
    const { container, set } = fleet({
      tenants: ["t_a"],
      plans: [["t_a", "p_gone"]],
      packages: [],
      overrides: {},
    })
    expect(await keepOwnKeys(container as never, NOW)).toEqual({
      kept: [],
      unknownPackage: ["t_a"],
    })
    expect(set).not.toHaveBeenCalled()
  })
})
