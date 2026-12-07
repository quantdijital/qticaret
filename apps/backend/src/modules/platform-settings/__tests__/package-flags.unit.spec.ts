import {
  AI_OWN_KEYS,
  AI_PLATFORM_CREDITS,
  EXCHANGE_RATES_ACCEPT_JUMP,
  INTERNATIONAL_SALES_READY,
  MARKETPLACES_N11,
  MARKETPLACES_TRENDYOL,
  PRODUCT_VIDEOS,
  featureRegistry,
  isPlanFlag,
  isShopSwitched,
} from "../features"
import type { FeatureDefinition } from "../features"
import { effectiveValue } from "../service-platform-flags"

const pkg = (defaultGrant: boolean): FeatureDefinition => ({
  default: defaultGrant,
  owner: "package",
  labelKey: "x.label",
  descriptionKey: "x.description",
})

const KEY = "some.package_flag"

/** adr/0085 Ek 2026-12-06: the package grants, the shop switches. */
describe("package flags", () => {
  it("are the package's features; acknowledgements stay the platform's", () => {
    const byOwner = (owner: string) =>
      Object.entries(featureRegistry({ NODE_ENV: "production" }))
        .filter(([, definition]) => definition.owner === owner)
        .map(([key]) => key)
        .sort()

    expect(byOwner("package")).toEqual(
      [
        AI_OWN_KEYS,
        AI_PLATFORM_CREDITS,
        MARKETPLACES_N11,
        MARKETPLACES_TRENDYOL,
        PRODUCT_VIDEOS,
      ].sort()
    )
    expect(byOwner("platform")).toEqual(
      [EXCHANGE_RATES_ACCEPT_JUMP, INTERNATIONAL_SALES_READY].sort()
    )
  })

  it("the plan sets platform and package flags; the shop switches tenant and package flags", () => {
    const tenant = { ...pkg(false), owner: "tenant" as const }
    const platform = { ...pkg(false), owner: "platform" as const }

    expect([tenant, platform, pkg(false)].map(isPlanFlag)).toEqual([false, true, true])
    expect([tenant, platform, pkg(false)].map(isShopSwitched)).toEqual([true, false, true])
    expect(isPlanFlag(undefined)).toBe(false)
    expect(isShopSwitched(undefined)).toBe(false)
  })

  it.each([
    // plan's value, shop's switch → granted, in force
    [true, undefined, true, true],
    [true, false, true, false],
    [true, true, true, true],
    [false, undefined, false, false],
    [false, true, false, false],
    [undefined, undefined, true, true],
  ])("grant %s and switch %s: granted %s, on %s", (planned, choice, granted, enabled) => {
    const platform = planned === undefined ? {} : { [KEY]: planned }
    const overrides = choice === undefined ? {} : { [KEY]: choice }

    expect(effectiveValue(pkg(true), { overrides, platform }, KEY)).toEqual({
      enabled,
      granted,
      overridden: choice !== undefined,
    })
  })

  it("is off without a grant when its default grants nothing, whatever the shop chose", () => {
    expect(effectiveValue(pkg(false), { overrides: { [KEY]: true }, platform: {} }, KEY)).toEqual({
      enabled: false,
      granted: false,
      overridden: true,
    })
  })

  it("keeps the shop's choice across a new grant: a switch turned off stays off", () => {
    const overrides = { [KEY]: false }
    const before = effectiveValue(pkg(false), { overrides, platform: { [KEY]: false } }, KEY)
    const after = effectiveValue(pkg(false), { overrides, platform: { [KEY]: true } }, KEY)

    expect(before).toMatchObject({ granted: false, enabled: false })
    expect(after).toMatchObject({ granted: true, enabled: false })
  })

  it("leaves platform flags to the plan, ignoring any stored switch", () => {
    const platform = { ...pkg(false), owner: "platform" as const }

    expect(
      effectiveValue(platform, { overrides: { [KEY]: false }, platform: { [KEY]: true } }, KEY)
    ).toEqual({ enabled: true, granted: true, overridden: true })
  })
})
