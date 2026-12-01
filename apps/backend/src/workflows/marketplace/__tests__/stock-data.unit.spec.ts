import { historyOf, stockListingsPage, storedKurus } from "../stock-data"

/**
 * The PR #645 review C1: the sent price is written in kuruş and read back
 * in kuruş (a numeric column comes back as a number or as text), never
 * through the lira conversion that grew it a hundredfold on every run.
 */

const service = {
  listMarketplaceListings: jest.fn(),
  listMarketplacePriceHistories: jest.fn(),
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))

const container = { resolve: jest.fn() }

it("reads a stored kuruş column as kuruş, whatever form it comes back in", () => {
  expect(storedKurus(13_890)).toBe(13_890)
  expect(storedKurus("13890")).toBe(13_890)
  expect(storedKurus("13890.000000")).toBe(13_890)
  expect(storedKurus(null)).toBeNull()
  expect(storedKurus(undefined)).toBeNull()
  expect(storedKurus("x")).toBeNull()
})

it("reads back the sent price it wrote, unchanged run after run", async () => {
  let stored: unknown = 13_890
  service.listMarketplaceListings.mockImplementation(() =>
    Promise.resolve([
      {
        id: "mpl_1",
        variant_id: "variant_1",
        remote_key: "B-1",
        status: "paused",
        stock_price_hash: null,
        last_sent_price: stored,
        price_override: null,
      },
    ])
  )
  for (let runs = 0; runs < 3; runs++) {
    const [row] = await stockListingsPage(container, "trendyol", ["paused"], null, 10)
    expect(row?.last_sent_price).toBe(13_890)
    // What the send writes back is what it read (a paused listing: 0 at its last price)
    stored = String(row?.last_sent_price)
  }
})

it("reads the history's prices in kuruş too", async () => {
  service.listMarketplacePriceHistories.mockResolvedValue([
    {
      listing_id: "mpl_1",
      day: "2026-12-19",
      min_price: "9000",
      last_price: 9_500,
      prev_price: null,
    },
  ])
  const history = await historyOf(container, "trendyol", ["mpl_1"], "2026-12-20")
  expect(history.get("mpl_1")).toEqual([
    { day: "2026-12-19", min_price: 9_000, last_price: 9_500, prev_price: null },
  ])
})
