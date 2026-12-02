import { devPlatformFlags } from "../service-platform-flags"
import { parseEnv } from "../../../lib/env"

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

  it("is refused by the env schema off development", () => {
    expect(() =>
      parseEnv({ ...process.env, NODE_ENV: "production", DEV_PLATFORM_FLAGS: "marketplaces.n11" })
    ).toThrow(/DEV_PLATFORM_FLAGS/)
  })
})
