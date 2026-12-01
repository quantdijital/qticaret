import type { MarketplaceAdapter } from "../../../lib/marketplaces/adapter"
import { MARKETPLACE_MODULE } from "../../../modules/marketplace"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import { assertRunnable } from "../core"
import { assertStillOpen, duplicateKeys, remoteByKey } from "../listings-push-checks"

jest.mock("../core", () => ({ assertRunnable: jest.fn(() => Promise.resolve()) }))

const listed = (rows: { variant_id: string; remote_key: string }[], enabled = true) => {
  const services: Record<string, unknown> = {
    [MARKETPLACE_MODULE]: { listMarketplaceListings: jest.fn(() => Promise.resolve(rows)) },
    [PLATFORM_SETTINGS_MODULE]: { isFeatureEnabled: jest.fn(() => Promise.resolve(enabled)) },
  }
  return { resolve: (key: string) => services[key] } as never
}

describe("a push's barcodes claimed twice (review D1)", () => {
  it("stops both variants of one barcode, its EAN on one and barcode on the other", async () => {
    const dupes = await duplicateKeys(listed([]), "trendyol", [
      { variantId: "variant_a", key: "8690000000001" },
      { variantId: "variant_b", key: " 8690000000001 " },
      { variantId: "variant_c", key: "8690000000002" },
      { variantId: "variant_d", key: null },
    ])
    expect([...dupes].sort()).toEqual(["variant_a", "variant_b"])
  })

  it("stops a variant whose barcode another variant is already listed under, not its own row", async () => {
    const container = listed([
      { variant_id: "variant_x", remote_key: "8690000000003" },
      { variant_id: "variant_c", remote_key: "8690000000004" },
    ])
    const dupes = await duplicateKeys(container, "trendyol", [
      { variantId: "variant_a", key: "8690000000003" },
      { variantId: "variant_c", key: "8690000000004" },
    ])
    expect([...dupes]).toEqual(["variant_a"])
  })
})

describe("the channel checked before each batch (review D3)", () => {
  it("stops when the package flag is off, else asks the gate", async () => {
    await expect(assertStillOpen(listed([], false), "trendyol")).rejects.toThrow(
      "marketplaces.trendyol_not_in_plan"
    )
    await assertStillOpen(listed([]), "trendyol")
    expect(assertRunnable).toHaveBeenCalledWith(expect.anything(), "trendyol", "listings")
  })
})

describe("the marketplace's listings of new barcodes (review O1)", () => {
  it("reads them in one call with the job's beat, keeping only the asked ones", async () => {
    const readListings = jest.fn(() =>
      Promise.resolve({ items: [{ key: "1" }, { key: "9" }] as never[] })
    )
    const beat = jest.fn(() => Promise.resolve())
    const found = await remoteByKey(
      { readListings } as unknown as MarketplaceAdapter,
      ["1", "2"],
      beat
    )
    expect([...found.keys()]).toEqual(["1"])
    expect(readListings).toHaveBeenCalledTimes(1)
    expect(readListings).toHaveBeenCalledWith({ market: "default" }, { keys: ["1", "2"], beat })
  })
})
