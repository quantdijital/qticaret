import { platformFlags } from "@qticaret/types/control-plane"
import { PLANS_MODULE } from "../../modules/plans"
import { CP_AUDIT_MODULE } from "../../modules/cp-audit"
import {
  OWN_KEYS_FLAG,
  OWN_KEYS_KEPT_REASON,
  keepOwnKeys,
  shopsKeepingOwnKeys,
} from "../ai-own-keys-kept"

describe("own AI keys kept for the shops that had them (adr/0085 Ek 2026-12-03)", () => {
  it("the shared list: own keys a privilege, the platform's credits the default", () => {
    const flags = platformFlags("production")
    expect(flags.find((flag) => flag.key === OWN_KEYS_FLAG)?.default).toBe(false)
    expect(flags.find((flag) => flag.key === "ai.platform_credits")?.default).toBe(true)
  })

  it("keeps only the shops that had them through the old default", () => {
    const kept = shopsKeepingOwnKeys({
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
    // A package that names the flag keeps its word; a shop's own exception stays as it is
    expect(kept).toEqual(["t_default", "t_unknown_package"])
  })

  it("writes one exception per kept shop, with the reason, and audits it", async () => {
    const overrides: Record<string, { key: string }[]> = {
      t_a: [],
      t_b: [{ key: OWN_KEYS_FLAG }],
    }
    const set = jest.fn().mockResolvedValue({ before: null })
    const record = jest.fn().mockResolvedValue({})
    const plans = {
      plansOf: jest.fn().mockResolvedValue(
        new Map([
          ["t_a", "p1"],
          ["t_b", "p1"],
        ])
      ),
      packages: jest.fn().mockResolvedValue([{ id: "p1", features: {} }]),
      featureOverridesOf: jest.fn((id: string) => Promise.resolve(overrides[id] ?? [])),
      setFeatureOverride: set,
    }
    const container = {
      resolve: (key: string) =>
        key === PLANS_MODULE ? plans : key === CP_AUDIT_MODULE ? { record } : null,
    }

    expect(await keepOwnKeys(container as never)).toEqual(["t_a"])
    expect(set).toHaveBeenCalledTimes(1)
    expect(set).toHaveBeenCalledWith(
      "t_a",
      OWN_KEYS_FLAG,
      expect.objectContaining({ enabled: true, expires_at: null, reason: OWN_KEYS_KEPT_REASON })
    )
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "system", resource_id: "t_a", actor_type: "system" })
    )
  })
})
