import { logger } from "../../../lib/logging"
import { dropKeptPrices, keptDropOf } from "../stock-kept"

/**
 * PR #690 review C1/D4: the stock run drops for good a kept marketplace
 * pair past its days or beside another sale price, and leaves a trace.
 */

const service = { updateMarketplaceListings: jest.fn() }
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))

const pair = { sale: 129_950, list: 149_900, adopted_on: "2026-12-10" }
const listing = (patch: Record<string, unknown> = {}) => ({
  id: "mplst_1",
  price_override: { sale_price: 129_950 },
  marketplace_prices: pair,
  ...patch,
})

beforeEach(() => {
  jest.clearAllMocks()
})

describe("keptDropOf", () => {
  it("keeps a pair inside its days beside its own sale price", () => {
    expect(keptDropOf(listing(), "2026-12-19")).toBeNull()
    expect(keptDropOf(listing({ marketplace_prices: null }), "2026-12-30")).toBeNull()
  })

  it("drops one past its days, without its day, or beside another price", () => {
    expect(keptDropOf(listing(), "2026-12-20")).toEqual({ id: "mplst_1", reason: "expired" })
    expect(
      keptDropOf(listing({ marketplace_prices: { sale: 129_950, list: 149_900 } }), "2026-12-11")
    ).toEqual({ id: "mplst_1", reason: "expired" })
    expect(keptDropOf(listing({ price_override: { sale_price: 1 } }), "2026-12-11")).toEqual({
      id: "mplst_1",
      reason: "price_changed",
    })
    expect(keptDropOf(listing({ price_override: null }), "2026-12-11")).toEqual({
      id: "mplst_1",
      reason: "price_changed",
    })
  })
})

describe("dropKeptPrices", () => {
  it("clears the pairs and logs how many went and why", async () => {
    const info = jest.spyOn(logger, "info").mockImplementation(() => undefined)
    await dropKeptPrices({ resolve: jest.fn() }, "trendyol", [
      { id: "mplst_1", reason: "expired" },
      { id: "mplst_2", reason: "expired" },
      { id: "mplst_3", reason: "price_changed" },
    ])
    expect(service.updateMarketplaceListings).toHaveBeenCalledWith([
      { id: "mplst_1", marketplace_prices: null },
      { id: "mplst_2", marketplace_prices: null },
      { id: "mplst_3", marketplace_prices: null },
    ])
    expect(info).toHaveBeenCalledWith({
      event: "marketplaces.kept_list_price_dropped",
      channel: "trendyol",
      reason: "expired",
      count: 2,
    })
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "price_changed", count: 1 })
    )
    info.mockRestore()
  })

  it("writes nothing with nothing to drop", async () => {
    await dropKeptPrices({ resolve: jest.fn() }, "trendyol", [])
    expect(service.updateMarketplaceListings).not.toHaveBeenCalled()
  })
})
