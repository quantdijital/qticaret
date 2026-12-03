import { listingSettingsOf } from "../../../lib/marketplaces/listing-settings"
import { dayBefore, turkeyDay } from "../../../lib/marketplaces/price-reference"
import { listingPriceOf, productListingPrices } from "../listing-prices"

/** The price window's read (T-P4): the server's price, as the stock run would send it. */

const service = { listMarketplaceListings: jest.fn() }
jest.mock("../listings-context", () => ({
  marketplaceOf: () => service,
  listingSettings: () =>
    Promise.resolve(listingSettingsOf({ price_percent: 10, price_rounding: "whole" })),
}))
const selling = jest.fn()
jest.mock("../../pricing/selling-prices", () => ({
  sellingPrices: (...args: unknown[]) => selling(...args) as unknown,
}))

const graph = jest.fn()
const container = { resolve: () => ({ graph }) }

beforeEach(() => {
  jest.clearAllMocks()
})

describe("listingPriceOf", () => {
  const settings = listingSettingsOf({ price_percent: 10, price_fixed: 0, price_rounding: "x90" })

  it("applies the channel's rule, or the listing's own over it", () => {
    expect(listingPriceOf(settings, null, 10_000)).toBe(11_090)
    expect(listingPriceOf(settings, { price_percent: 0, price_rounding: "none" }, 10_000)).toBe(
      10_000
    )
  })

  it("keeps a fixed sale price whatever our price, and nothing without a price", () => {
    expect(listingPriceOf(settings, { sale_price: 4_990 }, null)).toBe(4_990)
    expect(listingPriceOf(settings, null, null)).toBeNull()
  })
})

it("reads a product's listings with our price, the rule's price and the override", async () => {
  service.listMarketplaceListings.mockResolvedValue([
    {
      variant_id: "variant_1",
      status: "active",
      price_override: { price_percent: 20 },
      last_sent_price: "12000",
    },
    {
      variant_id: "variant_2",
      status: "draft",
      price_override: { sale_price: 129_950 },
      // Adopted two days ago: kept eight more days (review C1/D4)
      marketplace_prices: {
        sale: 129_950,
        list: 149_900,
        adopted_on: dayBefore(turkeyDay(new Date()), 2),
      },
      last_sent_price: null,
    },
  ])
  graph.mockResolvedValue({
    data: [
      {
        id: "variant_1",
        title: "Küçük",
        sku: "S-1",
        prices: [{ amount: 100, currency_code: "try", price_list_id: null }],
      },
      { id: "variant_2", title: "Büyük", sku: null, prices: [] },
    ],
  })
  selling.mockResolvedValue([
    { id: "variant_1", calculated_price: { calculated_amount: 90 } },
    { id: "variant_2", calculated_price: null },
  ])
  const rows = await productListingPrices(container, "trendyol", "prod_1")
  expect(rows).toEqual([
    {
      variant_id: "variant_1",
      title: "Küçük",
      sku: "S-1",
      status: "active",
      price_override: { price_percent: 20 },
      base_price: 9_000,
      price: 10_800,
      last_sent_price: 12_000,
      marketplace_list_price: null,
      marketplace_list_days_left: null,
    },
    {
      variant_id: "variant_2",
      title: "Büyük",
      sku: null,
      status: "draft",
      // The kept pair is the import's own column, never in the override the panel sends back
      price_override: { sale_price: 129_950 },
      base_price: null,
      price: 129_950,
      last_sent_price: null,
      marketplace_list_price: 149_900,
      marketplace_list_days_left: 8,
    },
  ])
})

it("reads nothing more for a product not listed", async () => {
  service.listMarketplaceListings.mockResolvedValue([])
  await expect(productListingPrices(container, "trendyol", "prod_1")).resolves.toEqual([])
  expect(graph).not.toHaveBeenCalled()
})
