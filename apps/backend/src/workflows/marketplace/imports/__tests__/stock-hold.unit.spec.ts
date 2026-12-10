import { Modules } from "@medusajs/framework/utils"
import { importOptionsSchema } from "../../../../lib/marketplaces/import/types"
import type { ItemVariant } from "../../../../lib/marketplaces/import/types"
import type { WorkContext } from "../create"
import { createFromItem } from "../create"
import { linkFromItem } from "../link"
import type { ItemRow } from "../runs"
import { keptPrices } from "../workflows"

/**
 * PR #683 review C1, C2: a listing the import adopts waits (draft, nothing
 * sent) when our stock is not the marketplace's: a new product made
 * without its stock, or a linked one whose stock is below the
 * marketplace's on any variant. Both numbers stay on the item.
 */

const createRun = jest.fn<Promise<unknown>, [unknown]>()
const linkRun = jest.fn<Promise<unknown>, [unknown]>()
jest.mock("../workflows", () => ({
  ...jest.requireActual<object>("../workflows"),
  importMarketplaceProductWorkflow: () => ({ run: createRun }),
  linkMarketplaceProductWorkflow: () => ({ run: linkRun }),
}))
const ourStock = jest.fn<Promise<Map<string, number | null>>, unknown[]>()
const sellsFrom = jest.fn<Promise<boolean>, unknown[]>()
jest.mock("../stock-ours", () => ({
  ourStock: (...args: unknown[]) => ourStock(...args),
  sellsFrom: (...args: unknown[]) => sellsFrom(...args),
}))
const productVariants = jest.fn<Promise<unknown[]>, unknown[]>()
jest.mock("../ours", () => ({ productVariants: (...args: unknown[]) => productVariants(...args) }))
jest.mock("../../listings-context", () => ({
  marketplaceOf: () => ({ listMarketplaceListings: () => Promise.resolve([]) }),
}))
jest.mock("../taxonomy", () => ({
  brandFor: () => Promise.resolve(null),
  categoryFor: () => Promise.resolve(null),
}))
jest.mock("../images", () => ({ attachImages: () => Promise.resolve({ refused: [] }) }))
const refs = { shop: { locationId: null as string | null }, skus: new Map(), vatRates: [] }
jest.mock("../../../catalog/import/references", () => ({
  importReferences: () => Promise.resolve(refs),
}))
const planImport = jest.fn<unknown, unknown[]>()
jest.mock("../../../catalog/import/plan", () => ({
  planImport: (...args: unknown[]) => planImport(...args),
}))

const container = {
  resolve: (key: string) => {
    if (key === Modules.PRODUCT) {
      return { listProducts: () => Promise.resolve([]) }
    }
    if (key === "__pg_connection__") {
      // The link's keyless mark (`link-mark.ts`)
      return { raw: () => Promise.resolve({ rows: [] }) }
    }
    throw new Error(`unexpected ${key}`)
  },
}

const variant = (over: Partial<ItemVariant> = {}): ItemVariant => ({
  listing_key: "B1",
  barcode: "B1",
  stock_code: "S1",
  remote_listing_id: null,
  options: {},
  quantity: 3,
  sale_price: 24_990,
  list_price: 24_990,
  vat_rate: 20,
  match: null,
  already_linked: false,
  ...over,
})

const item = (over: Partial<ItemRow> = {}): ItemRow => ({
  id: "mpimi_1",
  run_id: "mpimr_1",
  remote_key: "G1",
  title: "Şef Bıçağı",
  brand: null,
  category_path: null,
  image_url: null,
  image_count: 0,
  remote_state: "on_sale",
  variant_count: 1,
  payload: { description: null, brand: null, category: null, attributes: {}, images: [] },
  variants: [variant()],
  decision: "create",
  reason_code: "no_match",
  action: "create",
  target_product_id: null,
  status: "pending",
  product_id: null,
  error_code: null,
  warnings: [],
  attempts: 1,
  updated_at: new Date(),
  ...over,
})

const work = (options: Partial<WorkContext["options"]> = {}): WorkContext => ({
  container,
  channel: "trendyol",
  options: { ...importOptionsSchema.parse({}), ...options },
  taxonomy: {} as WorkContext["taxonomy"],
  pace: {} as WorkContext["pace"],
  job_id: null,
  actor_id: null,
  at: new Date("2026-12-03T10:00:00Z"),
})

interface Adopted {
  hold: boolean
  keep_sale_price: number | null
}
const adoptedOf = (run: jest.Mock<Promise<unknown>, [unknown]>): Adopted[] =>
  (run.mock.calls[0]?.[0] as { input: { adopt?: { listings: Adopted[] }; listings?: Adopted[] } })
    .input.adopt?.listings ??
  (run.mock.calls[0]?.[0] as { input: { listings: Adopted[] } }).input.listings

beforeEach(() => {
  jest.clearAllMocks()
  refs.shop.locationId = null
  planImport.mockReturnValue({ plan: { product: {} }, problems: [] })
  createRun.mockResolvedValue({ result: { product_id: "prod_new" } })
  linkRun.mockResolvedValue({ result: { ids: ["l1"] } })
})

describe("a new product's listings (review C1)", () => {
  it("wait when the shop has no warehouse: no stock written, nothing to send", async () => {
    const outcome = await createFromItem(work(), item())
    expect(adoptedOf(createRun)[0]?.hold).toBe(true)
    expect(outcome.warnings).toEqual(expect.arrayContaining(["stock_skipped", "stock_mismatch"]))
    expect(outcome.variants?.[0]).toMatchObject({ quantity: 3, our_quantity: 0 })
  })

  it("wait when the stock went to a warehouse the channel does not sell from", async () => {
    refs.shop.locationId = "sloc_other"
    sellsFrom.mockResolvedValue(false)
    const outcome = await createFromItem(work(), item())
    expect(adoptedOf(createRun)[0]?.hold).toBe(true)
    expect(outcome.warnings).toContain("stock_mismatch")
  })

  it("go live with the marketplace's stock written where the channel sells from", async () => {
    refs.shop.locationId = "sloc_1"
    sellsFrom.mockResolvedValue(true)
    const outcome = await createFromItem(work(), item())
    expect(adoptedOf(createRun)[0]?.hold).toBe(false)
    expect(outcome.warnings).not.toContain("stock_mismatch")
    expect(outcome.variants?.[0]).toMatchObject({ our_quantity: 3 })
  })

  it("keep no 0 price on the listing (review O1)", async () => {
    await createFromItem(work(), item({ variants: [variant({ sale_price: 0 })] }))
    expect(adoptedOf(createRun)[0]?.keep_sale_price).toBeNull()
  })

  it("never take a code that met ours, whatever the scan called the item (review D1)", async () => {
    const met = variant({ match: { variant_id: "v9", product_id: "p9", by: "barcode" } })
    await createFromItem(work(), item({ decision: "link", variants: [met] }))
    const sheet = planImport.mock.calls[0]?.[0] as { variants: Record<string, unknown>[] }
    expect(sheet.variants[0]).not.toHaveProperty("barcode")
    expect(sheet.variants[0]).not.toHaveProperty("sku")
  })
})

describe("a linked product's listings (review C2)", () => {
  const linked = () =>
    item({ decision: "link", reason_code: "all_matched", action: "link", target_product_id: "p1" })

  beforeEach(() => {
    productVariants.mockResolvedValue([
      { variant_id: "v1", product_id: "p1", barcode: "B1", sku: null, options: {} },
    ])
  })

  it("wait when ours is below the marketplace's, both numbers kept", async () => {
    ourStock.mockResolvedValue(new Map([["v1", 1]]))
    const outcome = await linkFromItem(work(), linked())
    expect(adoptedOf(linkRun)[0]?.hold).toBe(true)
    expect(outcome.warnings).toContain("stock_mismatch")
    expect(outcome.variants?.[0]).toMatchObject({ quantity: 3, our_quantity: 1 })
  })

  it("wait when ours is 0", async () => {
    ourStock.mockResolvedValue(new Map([["v1", 0]]))
    const outcome = await linkFromItem(work(), linked())
    expect(adoptedOf(linkRun)[0]?.hold).toBe(true)
    expect(outcome.variants?.[0]).toMatchObject({ our_quantity: 0 })
  })

  it("go live when ours is the marketplace's or more", async () => {
    ourStock.mockResolvedValue(new Map([["v1", 3]]))
    const outcome = await linkFromItem(work(), linked())
    expect(adoptedOf(linkRun)[0]?.hold).toBe(false)
    expect(outcome.warnings).not.toContain("stock_mismatch")
  })

  it("go live when our variant keeps no stock (none is sent for it)", async () => {
    ourStock.mockResolvedValue(new Map([["v1", null]]))
    const outcome = await linkFromItem(work(), linked())
    expect(adoptedOf(linkRun)[0]?.hold).toBe(false)
    expect(outcome.variants?.[0]).toMatchObject({ our_quantity: null })
  })

  it("keep the marketplace's list price beside its sale price (walk defect 2)", async () => {
    ourStock.mockResolvedValue(new Map([["v1", 9]]))
    await linkFromItem(
      work(),
      item({
        ...linked(),
        variants: [variant({ sale_price: 129_950, list_price: 149_900 })],
      })
    )
    expect(adoptedOf(linkRun)[0]).toMatchObject({
      keep_sale_price: 129_950,
      keep_list_price: 149_900,
    })
  })

  it("say so when the list price is too far above to keep (review D5)", async () => {
    ourStock.mockResolvedValue(new Map([["v1", 9]]))
    const outcome = await linkFromItem(
      work(),
      item({ ...linked(), variants: [variant({ sale_price: 10_000, list_price: 100_001 })] })
    )
    expect(outcome.warnings).toContain("list_price_not_kept")
    const fine = await linkFromItem(
      work(),
      item({ ...linked(), variants: [variant({ sale_price: 10_000, list_price: 100_000 })] })
    )
    expect(fine.warnings).not.toContain("list_price_not_kept")
  })
})

describe("the pair an adopted listing keeps (review C1/O1)", () => {
  const at = new Date("2026-12-10T21:30:00Z")

  it("goes in its own column with the adoption day, never in the override", () => {
    expect(keptPrices(129_950, 149_900, at)).toEqual({
      price_override: { sale_price: 129_950 },
      // Turkey's day: 00:30 on the 11th there
      marketplace_prices: { sale: 129_950, list: 149_900, adopted_on: "2026-12-11" },
    })
  })

  it("reads the date a workflow step gets as its ISO string", () => {
    expect(keptPrices(129_950, 149_900, at.toISOString())).toEqual(keptPrices(129_950, 149_900, at))
  })

  it("is only the sale price with no discount or a list price too high, nothing without one", () => {
    expect(keptPrices(129_950, null, at)).toEqual({ price_override: { sale_price: 129_950 } })
    expect(keptPrices(10_000, 100_001, at)).toEqual({ price_override: { sale_price: 10_000 } })
    expect(keptPrices(null, 149_900, at)).toEqual({})
  })
})

describe("a variant without the channel's listing key (walk defect 3)", () => {
  it("makes the product and says its listing is not linked", async () => {
    const outcome = await createFromItem(
      work(),
      item({ variants: [variant({ listing_key: null, barcode: null })] })
    )
    expect(outcome.warnings).toContain("listing_unlinked")
    expect(adoptedOf(createRun)).toEqual([])
  })

  it("is done on a link with nothing to adopt, not failed", async () => {
    productVariants.mockResolvedValue([
      { variant_id: "v1", product_id: "p1", barcode: null, sku: "S1", options: {} },
    ])
    const outcome = await linkFromItem(
      work(),
      item({
        decision: "link",
        reason_code: "all_matched",
        action: "link",
        target_product_id: "p1",
        variants: [variant({ listing_key: null, barcode: null })],
      })
    )
    expect(outcome).toEqual({ product_id: "p1", warnings: ["listing_unlinked"] })
    expect(linkRun).not.toHaveBeenCalled()
  })
})
