import { contentBaseline, isBaseline } from "../../../lib/marketplaces/content-baseline"
import type { ProductSnapshot } from "../../../lib/marketplaces/listing-build"
import { turkeyDay } from "../../../lib/marketplaces/price-reference"
import { markProductChanged, setContentBaseline, setPriceOverride } from "../listings-changes"
import { loadSnapshots } from "../listings-data"

jest.mock("../listings-data", () => ({ loadSnapshots: jest.fn() }))
jest.mock("../stock-dirty", () => ({ markStockDirty: () => Promise.resolve() }))

/**
 * Walk defect 1: the product import's own writes (pictures, description)
 * leave an adopted listing as it was; an edit of the shop's afterwards
 * still marks it "değişiklik var".
 */

const loaded = loadSnapshots as jest.MockedFunction<typeof loadSnapshots>

const image = { id: "file_1", url: "https://cdn.example/1.jpg", width: 800, height: 800, bytes: 1 }
const variant = {
  id: "variant_1",
  sku: "SKU-1",
  barcode: "869000",
  manageInventory: true,
  options: {},
  tryPrice: 129_950,
}

const product = (patch: Partial<ProductSnapshot> = {}): ProductSnapshot => ({
  id: "prod_1",
  title: "Şef bıçağı",
  description: "<p>Çelik</p>",
  brand: { id: "brand_1", name: "Örnek" },
  fields: {},
  categoryIds: ["cat_1"],
  primaryCategoryId: "cat_1",
  images: [image],
  attributes: { Malzeme: ["Çelik"] },
  desi: 1,
  published: false,
  vatRate: 20,
  variants: [variant],
  ...patch,
})

const service = {
  listMarketplaceListings: jest.fn(),
  updateMarketplaceListings: jest.fn(),
}
const container = { resolve: () => service }

beforeEach(() => {
  jest.resetAllMocks()
})

describe("the content baseline", () => {
  it("ignores price and the published state; sees a content edit", () => {
    const first = contentBaseline(product())
    expect(isBaseline(first)).toBe(true)
    expect(
      contentBaseline(
        product({
          published: true,
          variants: [{ ...variant, tryPrice: 99 }],
        })
      )
    ).toBe(first)
    expect(contentBaseline(product({ title: "Başka" }))).not.toBe(first)
    expect(contentBaseline(product({ images: [image, { ...image, id: "f2" }] }))).not.toBe(first)
  })

  it("is written on the adopted listings after the import's last write, clearing a dirty mark", async () => {
    loaded.mockResolvedValue([product()])
    await setContentBaseline(container, "prod_1", ["mplst_1"])
    expect(service.updateMarketplaceListings).toHaveBeenCalledWith([
      { id: "mplst_1", content_hash: contentBaseline(product()), content_dirty_at: null },
    ])
  })
})

describe("a product event on an adopted listing", () => {
  const row = (hash: string | null) => ({
    id: "mplst_1",
    status: "active",
    content_dirty_at: null,
    content_hash: hash,
  })

  it("leaves it clean when our content is the imported one", async () => {
    loaded.mockResolvedValue([product()])
    service.listMarketplaceListings.mockResolvedValue([row(contentBaseline(product()))])
    await markProductChanged(container, "prod_1", "edited")
    expect(service.updateMarketplaceListings).not.toHaveBeenCalled()
  })

  it("marks it once the shop edited the product", async () => {
    loaded.mockResolvedValue([product({ title: "Yeni başlık" })])
    service.listMarketplaceListings.mockResolvedValue([row(contentBaseline(product()))])
    const now = new Date("2026-12-20T10:00:00Z")
    await markProductChanged(container, "prod_1", "edited", now)
    expect(service.updateMarketplaceListings).toHaveBeenCalledWith([
      { id: "mplst_1", content_dirty_at: now },
    ])
  })

  it("marks a listing we sent on any edit, as before", async () => {
    service.listMarketplaceListings.mockResolvedValue([row("a".repeat(64))])
    const now = new Date("2026-12-20T10:00:00Z")
    await markProductChanged(container, "prod_1", "edited", now)
    expect(loaded).not.toHaveBeenCalled()
    expect(service.updateMarketplaceListings).toHaveBeenCalledWith([
      { id: "mplst_1", content_dirty_at: now },
    ])
  })
})

describe("the shop's own price on an adopted listing (walk defect 2, review C1/O1)", () => {
  const pair = { sale: 129_950, list: 149_900, adopted_on: turkeyDay(new Date()) }
  beforeEach(() => {
    service.listMarketplaceListings.mockResolvedValue([{ id: "mplst_1", marketplace_prices: pair }])
  })

  it("keeps the marketplace's pair, in its own column, while the sale price is its own", async () => {
    const saved = await setPriceOverride(container, "trendyol", "variant_1", {
      sale_price: 129_950,
      stock_buffer: 2,
    })
    expect(saved).toEqual({ sale_price: 129_950, stock_buffer: 2 })
    expect(service.updateMarketplaceListings).toHaveBeenCalledWith({
      id: "mplst_1",
      price_override: { sale_price: 129_950, stock_buffer: 2 },
    })
  })

  it("drops it for good once the shop sets another price or none", async () => {
    await setPriceOverride(container, "trendyol", "variant_1", { sale_price: 119_900 })
    expect(service.updateMarketplaceListings).toHaveBeenLastCalledWith({
      id: "mplst_1",
      price_override: { sale_price: 119_900 },
      marketplace_prices: null,
    })
    await setPriceOverride(container, "trendyol", "variant_1", null)
    expect(service.updateMarketplaceListings).toHaveBeenLastCalledWith({
      id: "mplst_1",
      price_override: null,
      marketplace_prices: null,
    })
  })

  it("drops a pair past its days whatever the price", async () => {
    service.listMarketplaceListings.mockResolvedValue([
      { id: "mplst_1", marketplace_prices: { ...pair, adopted_on: "2026-01-01" } },
    ])
    await setPriceOverride(container, "trendyol", "variant_1", { sale_price: 129_950 })
    expect(service.updateMarketplaceListings).toHaveBeenLastCalledWith({
      id: "mplst_1",
      price_override: { sale_price: 129_950 },
      marketplace_prices: null,
    })
  })
})
