import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { readProductBoard } from "../../../../api/admin/product-board/read"
import type { BulkProduct } from "../../../catalog/bulk-edit/products"
import { assignChange } from "../kinds/assign-change"
import { stillAsWritten } from "../kinds/bulk-kind"
import { priceLines } from "../kinds/prices-plan"
import type { PriceProduct } from "../kinds/prices-plan"
import { resolveProducts } from "../targets"

/**
 * PR #688 review O2, O3, D1, D2, D3: an undo that leaves a hand's change
 * alone, a target read only in part refused, the cost held against the net
 * price, each variant's own "before", and the model's words gated.
 */

jest.mock("../../../../links/product-brand", () => ({
  __esModule: true,
  default: { entryPoint: "product_brand" },
}))
jest.mock("../../../../api/admin/product-board/read", () => ({ readProductBoard: jest.fn() }))

const board = readProductBoard as unknown as jest.Mock

/** A container whose query answers by entity: named rows, and linked products with a count. */
function containerOf(answers: Record<string, { data: unknown[]; count?: number }>) {
  const graph = jest.fn((request: { entity: string }) => {
    const answer = answers[request.entity] ?? { data: [] }
    return Promise.resolve({
      data: answer.data,
      metadata: { count: answer.count ?? answer.data.length },
    })
  })
  // Brands are read from their module (a name is checked against every kind: Ek "Belirsiz adlar")
  const brands = { listBrands: jest.fn(() => Promise.resolve(answers["brand"]?.data ?? [])) }
  const container = {
    resolve: (key: string) => (key === ContainerRegistrationKeys.QUERY ? { graph } : brands),
  } as unknown as MedusaContainer
  return { container, graph }
}

const ids = (n: number) =>
  Array.from({ length: n }, (_, index) => ({ id: `prod_${String(index)}` }))

beforeEach(() => {
  board.mockReset()
})

describe("a target read only in part (O3)", () => {
  it("refuses a collection wider than one page of links", async () => {
    const { container } = containerOf({
      product_collection: { data: [{ id: "pcol_1", title: "Yaz" }] },
      product: { data: ids(1000), count: 1500 },
    })

    const found = await resolveProducts(container, { collection: "Yaz" })

    expect(found).toMatchObject({ ok: false, error: "too_many_products", count: 1500 })
    expect(board).not.toHaveBeenCalled()
  })

  it("refuses a tag whose list was read in part, rather than a short intersection", async () => {
    const { container } = containerOf({
      product_tag: { data: [{ id: "ptag_1", value: "yeni" }] },
      product: { data: ids(3) },
    })
    board.mockResolvedValueOnce({ ids: ["prod_0"], count: 1500 })

    const found = await resolveProducts(container, { tag: "yeni" })

    expect(found).toMatchObject({ ok: false, error: "too_many_products" })
  })

  it("takes a complete one and says its scope", async () => {
    const { container } = containerOf({
      product_tag: { data: [{ id: "ptag_1", value: "yeni" }] },
      product: { data: ids(3) },
    })
    board.mockResolvedValueOnce({ ids: ["prod_0", "prod_1", "prod_9"], count: 3 })

    const found = await resolveProducts(container, { tag: "yeni" })

    expect(found).toEqual({
      ok: true,
      ids: ["prod_0", "prod_1"],
      scope: ["Etiket: yeni (3 ürün)"],
      wide: false,
    })
  })

  it("marks every product as wide, and names the scope", async () => {
    const { container } = containerOf({})
    board.mockResolvedValueOnce({ ids: ["prod_0"], count: 1 })

    const found = await resolveProducts(container, { all: true })

    expect(found).toEqual({ ok: true, ids: ["prod_0"], scope: ["Tüm ürünler"], wide: true })
  })
})

describe("the model's words (D3)", () => {
  it("refuses search words with markup before any read", async () => {
    const { container, graph } = containerOf({})

    const found = await resolveProducts(container, { search: "<b>bıçak</b>" })

    expect(found).toMatchObject({ ok: false, error: "text_refused" })
    expect(graph).not.toHaveBeenCalled()
    expect(board).not.toHaveBeenCalled()
  })

  it("refuses a new tag name the gate refuses, and takes a plain one", async () => {
    const { container } = containerOf({ product_tag: { data: [] } })

    const bad = await assignChange(container, { operation: "add", tag: "<script>x</script>" })
    const good = await assignChange(container, { operation: "add", tag: "Yaz indirimi" })

    expect(bad).toMatchObject({ error: "text_refused" })
    expect(good).toMatchObject({ newTag: true, name: "Yaz indirimi" })
  })
})

describe("a brand or main category undo (O2)", () => {
  const productWith = (brand: string | null, category: string | null) =>
    ({
      id: "prod_1",
      brand: brand === null ? null : { id: brand },
      product_extension: { primary_category_id: category },
    }) as unknown as BulkProduct

  it("goes back only where the value is still what the action wrote", () => {
    const diff = { brand_id: { before: "brand_B", after: "brand_A" } }

    expect(stillAsWritten(productWith("brand_A", null), diff)).toBe(true)
    expect(stillAsWritten(productWith("brand_C", null), diff)).toBe(false)
    expect(stillAsWritten(productWith(null, null), diff)).toBe(false)
  })

  it("checks the main category the same way and lets other fields pass", () => {
    const diff = {
      primary_category_id: { before: null, after: "pcat_1" },
      tags: { before: [], after: ["yeni"] },
    }

    expect(stillAsWritten(productWith(null, "pcat_1"), diff)).toBe(true)
    expect(stillAsWritten(productWith(null, "pcat_2"), diff)).toBe(false)
  })
})

const priced = (variants: { amount: number; cost?: number }[]): PriceProduct => ({
  id: "prod_1",
  title: "Şef bıçağı",
  variants: variants.map((each, index) => ({
    id: `variant_${String(index)}`,
    title: `V${String(index)}`,
    prices: [
      { id: `price_${String(index)}`, currency_code: "try", amount: each.amount, rules_count: 0 },
    ],
    variant_extension: { cost: each.cost ?? null },
  })),
})

describe("the price card (D1, D2)", () => {
  it("holds the unit cost against the net price when the KDV rate is known", () => {
    // 100 TL + 10% = 110 TL with KDV; 91,67 TL net, under a 95 TL cost
    const product = priced([{ amount: 100, cost: 9_500 }])
    const rule = { mode: "percent" as const, value: 10 }

    expect(priceLines(product, rule, "none", 20)[0]?.below_cost).toBe(true)
    expect(priceLines(product, rule, "none", null)[0]?.below_cost).toBe(false)
  })

  it("shows each variant's own price when the product is skipped out of range", () => {
    const lines = priceLines(
      priced([{ amount: 100 }, { amount: 250 }]),
      { mode: "amount", value: -150 },
      "none"
    )

    expect(lines.map((line) => [line.before, line.note])).toEqual([
      [100, "bulk_edit.price_out_of_range"],
      [250, "bulk_edit.price_out_of_range"],
    ])
  })
})
