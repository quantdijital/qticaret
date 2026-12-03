import { AI_OWN_KEYS, featureDefinition } from "../features"
import type { FeatureDefinition } from "../features"
import { devPlatformFlags, effectiveValue, managedOnly } from "../service-platform-flags"
import { parseEnv } from "../../../lib/env"

function ownKeysDefinition(): FeatureDefinition {
  const definition = featureDefinition(AI_OWN_KEYS)
  if (definition === undefined) {
    throw new Error("ai.own_keys is not registered")
  }
  return definition
}
const OWN_KEYS_DEFINITION = ownKeysDefinition()

describe("devPlatformFlags", () => {
  it("turns on known platform flags on a development run", () => {
    expect(
      devPlatformFlags({
        NODE_ENV: "development",
        DEV_PLATFORM_FLAGS: "marketplaces.trendyol,marketplaces.n11",
      })
    ).toEqual({ "marketplaces.trendyol": true, "marketplaces.n11": true })
  })

  it("skips unknown and tenant-owned keys", () => {
    expect(
      devPlatformFlags({
        NODE_ENV: "development",
        DEV_PLATFORM_FLAGS: "nope.flag,catalog.non_physical,marketplaces.n11",
      })
    ).toEqual({ "marketplaces.n11": true })
  })

  it("is ignored outside development and test", () => {
    expect(
      devPlatformFlags({ NODE_ENV: "production", DEV_PLATFORM_FLAGS: "marketplaces.trendyol" })
    ).toEqual({})
    expect(devPlatformFlags({ DEV_PLATFORM_FLAGS: "marketplaces.trendyol" })).toEqual({})
  })

  it("unmanaged, turns own AI keys on: the platform's credits cannot run there (adr/0085 Ek 2026-12-03)", () => {
    const flags = managedOnly({}, false, {})
    expect(flags[AI_OWN_KEYS]).toBe(true)
    // The credits stay at their default (no gateway unmanaged); nothing else is turned on
    expect(Object.keys(flags)).toEqual([AI_OWN_KEYS])
    expect(managedOnly({}, false, { "marketplaces.n11": true })).toEqual({
      [AI_OWN_KEYS]: true,
      "marketplaces.n11": true,
    })
    const unmanaged = effectiveValue(
      OWN_KEYS_DEFINITION,
      { overrides: {}, platform: managedOnly({}, false, {}) },
      AI_OWN_KEYS
    )
    expect(unmanaged.enabled).toBe(true)
  })

  it("managed, takes the document's value; no document leaves own AI keys at the default (off)", () => {
    expect(managedOnly({ [AI_OWN_KEYS]: false }, true, {})).toEqual({ [AI_OWN_KEYS]: false })
    const none = effectiveValue(
      OWN_KEYS_DEFINITION,
      { overrides: {}, platform: managedOnly({}, true, { [AI_OWN_KEYS]: true }) },
      AI_OWN_KEYS
    )
    expect(none.enabled).toBe(false)
  })

  it("is refused by the env schema off development", () => {
    expect(() =>
      parseEnv({ ...process.env, NODE_ENV: "production", DEV_PLATFORM_FLAGS: "marketplaces.n11" })
    ).toThrow(/DEV_PLATFORM_FLAGS/)
  })
})
