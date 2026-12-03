import { Modules } from "@medusajs/framework/utils"
import { categoryFor, newTaxonomy } from "../taxonomy"

/**
 * PR #683 review D3: a category the import makes is live only when the
 * products come published (a draft's category is no empty live page); it
 * carries the import's mark, and an import made switched off is found
 * again rather than made twice.
 */

interface Made {
  name: string
  handle: string
  is_active: boolean
  metadata: Record<string, unknown>
  parent_category_id?: string
}
const made: Made[] = []
jest.mock("../../../brands/workflows", () => ({ saveBrandWorkflow: () => ({ run: jest.fn() }) }))
jest.mock("@medusajs/medusa/core-flows", () => ({
  ...jest.requireActual<object>("@medusajs/medusa/core-flows"),
  createProductCategoriesWorkflow: () => ({
    run: ({ input }: { input: { product_categories: Made[] } }) => {
      const rows = input.product_categories.map((each) => {
        made.push(each)
        return { id: `pcat_${String(made.length)}`, handle: each.handle }
      })
      return Promise.resolve({ result: rows })
    },
  }),
}))
const createMaps = jest.fn<Promise<unknown>, unknown[]>()
jest.mock("../../listings-context", () => ({
  marketplaceOf: () => ({
    listMarketplaceCategoryMaps: () => Promise.resolve([]),
    createMarketplaceCategoryMaps: (...args: unknown[]) => createMaps(...args),
  }),
}))

let categories: unknown[] = []
const container = {
  resolve: (key: string) => {
    if (key === Modules.PRODUCT) {
      return { listProductCategories: () => Promise.resolve(categories) }
    }
    throw new Error(`unexpected ${key}`)
  },
}

beforeEach(() => {
  made.length = 0
  categories = []
  jest.clearAllMocks()
})

const remote = { id: "411", name: "Bıçak", path: "Mutfak > Bıçak" }

describe("the categories an import makes (review D3)", () => {
  it("makes them switched off, marked, when the products come as drafts", async () => {
    const leaf = await categoryFor(container, newTaxonomy("trendyol", false), remote)
    expect(leaf).toEqual(expect.objectContaining({ created: true }))
    expect(made.map((each) => each.name)).toEqual(["Mutfak", "Bıçak"])
    for (const each of made) {
      expect(each.is_active).toBe(false)
      expect(each.metadata).toEqual({ marketplace_import: true })
    }
    expect(made[1]?.parent_category_id).toBe("pcat_1")
  })

  it("makes them live only when the products come published", async () => {
    await categoryFor(container, newTaxonomy("trendyol", true), remote)
    expect(made.map((each) => each.is_active)).toEqual([true, true])
  })

  it("finds an import's switched-off category again instead of making it twice", async () => {
    categories = [
      {
        id: "pcat_old",
        handle: "mutfak",
        parent_category_id: null,
        name: "Mutfak",
        is_active: false,
        metadata: { marketplace_import: true },
      },
    ]
    await categoryFor(container, newTaxonomy("trendyol", false), remote)
    expect(made.map((each) => each.name)).toEqual(["Bıçak"])
    expect(made[0]?.parent_category_id).toBe("pcat_old")
  })
})
