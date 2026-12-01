import { fakeSecret } from "@qticaret/testing"
import { isValidationError } from "../../errors"
import { ADAPTER_FACTORIES, createAdapter, hasAdapter } from "../registry"
import { TRENDYOL_CAPABILITIES, createTrendyolAdapter } from "../trendyol/adapter"
import { createTrendyolApi } from "../trendyol"

/** pazaryeri-standardi §2: an adapter is bound to its account; reads are required. */
describe("marketplace adapter contract", () => {
  const account = {
    channel: "trendyol" as const,
    market: "default",
    settings: { seller_id: "123456", test_mode: false },
    secrets: { api_key: fakeSecret(), api_secret: fakeSecret() },
  }

  it("makes every registered channel's adapter with its account", () => {
    for (const channel of Object.keys(ADAPTER_FACTORIES)) {
      expect(hasAdapter(channel as "trendyol")).toBe(true)
    }
    const adapter = createAdapter(account)
    expect(adapter.key).toBe("trendyol")
    for (const read of ["checkAccount", "listCategories", "categoryAttributes"] as const) {
      expect(typeof adapter[read]).toBe("function")
    }
  })

  it("refuses an incomplete account before any call", () => {
    let caught: unknown
    try {
      createAdapter({ ...account, secrets: { api_key: fakeSecret() } })
    } catch (error) {
      caught = error
    }
    expect(isValidationError(caught) && caught.safeMessage).toContain(
      "marketplaces.trendyol_not_connected"
    )
  })

  it("declares Trendyol's capabilities and its rate groups", () => {
    const adapter = createTrendyolAdapter(account, createTrendyolApi({ baseUrl: "http://x.test" }))
    expect(adapter.capabilities({ market: "default" })).toEqual(TRENDYOL_CAPABILITIES)
    expect(TRENDYOL_CAPABILITIES).toMatchObject({ listingKey: "barcode", maxStock: 20_000 })
    expect(adapter.rateLimits).toContainEqual({ group: "orders", perMinute: 30 })
  })
})
