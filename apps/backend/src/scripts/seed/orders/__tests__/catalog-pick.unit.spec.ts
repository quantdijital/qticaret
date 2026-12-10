import {
  MAX_VARIANTS,
  MIN_DEMO_VARIANTS,
  fitToStock,
  orderable,
  pickDemoCatalog,
} from "../catalog-pick"
import type { VariantCandidate } from "../catalog-pick"

function candidate(handle: string, variantId: string, extra: Partial<VariantCandidate> = {}) {
  return {
    handle,
    variantId,
    published: true,
    inSalesChannel: true,
    hasPrice: true,
    shippable: true,
    giftCard: false,
    available: 10,
    onMarketplace: false,
    ...extra,
  }
}

const demo = { handles: ["kupa", "havlu"], popularity: { kupa: 3 } }
const own = { ownCatalog: true }

describe("orderable", () => {
  it("needs published, sales channel, price, profile, stock and no gift card", () => {
    expect(orderable(candidate("a", "v1"))).toBe(true)
    expect(orderable(candidate("a", "v1", { available: null }))).toBe(true)
    for (const extra of [
      { published: false },
      { inSalesChannel: false },
      { hasPrice: false },
      { shippable: false },
      { giftCard: true },
      { available: 0 },
    ]) {
      expect(orderable(candidate("a", "v1", extra))).toBe(false)
    }
  })
})

describe("pickDemoCatalog", () => {
  it("uses the demo products with their popularity when enough can be ordered", () => {
    const candidates = [
      ...Array.from({ length: 4 }, (_, i) => candidate("kupa", `k${String(i)}`)),
      ...Array.from({ length: MIN_DEMO_VARIANTS - 4 }, (_, i) =>
        candidate("havlu", `h${String(i)}`)
      ),
      candidate("own", "o1"),
    ]
    const picked = pickDemoCatalog(candidates, demo)

    expect(picked.source).toBe("demo")
    expect(picked.variants.map((variant) => variant.id)).not.toContain("o1")
    expect(picked.variants.find((variant) => variant.id === "k0")?.weight).toBeCloseTo(0.75)
    expect(picked.variants.find((variant) => variant.id === "h0")?.weight).toBeCloseTo(0.25)
  })

  it("orders the shop's own products only when asked, never one on a marketplace", () => {
    const candidates = [
      candidate("kupa", "k0", { published: false }),
      candidate("own-a", "a1"),
      candidate("own-b", "b1", { available: 0 }),
      candidate("own-c", "c1", { hasPrice: false }),
      candidate("own-d", "d1", { onMarketplace: true }),
    ]
    expect(() => pickDemoCatalog(candidates, demo)).toThrow(/own-catalog/)

    const picked = pickDemoCatalog(candidates, demo, own)

    expect(picked.source).toBe("shop")
    expect(picked.variants.map((variant) => variant.id)).toEqual(["a1"])
  })

  it("caps the fallback, at most three variants a product, the same on every run", () => {
    const candidates = Array.from({ length: 30 }, (_, p) =>
      Array.from({ length: 5 }, (_, v) => candidate(`p${String(p)}`, `p${String(p)}-v${String(v)}`))
    ).flat()
    const first = pickDemoCatalog(candidates, demo, own)
    const second = pickDemoCatalog([...candidates].reverse(), demo, own)

    expect(first.variants).toHaveLength(MAX_VARIANTS)
    expect(second).toEqual(first)
    const perProduct = new Map<string, number>()
    for (const variant of first.variants) {
      const product = variant.id.split("-")[0] ?? ""
      perProduct.set(product, (perProduct.get(product) ?? 0) + 1)
    }
    expect(Math.max(...perProduct.values())).toBeLessThanOrEqual(3)
    const weights = first.variants.map((variant) => variant.weight)
    expect(Math.max(...weights)).toBeGreaterThan(Math.min(...weights))
  })

  it("says clearly when nothing can be ordered", () => {
    expect(() => pickDemoCatalog([candidate("a", "v1", { published: false })], demo, own)).toThrow(
      /nothing to order/
    )
    expect(() =>
      pickDemoCatalog([candidate("a", "v1", { onMarketplace: true })], demo, own)
    ).toThrow(/nothing to order/)
  })
})

describe("fitToStock", () => {
  it("never asks for more than is left; unlimited variants pass", () => {
    const variants = [
      { id: "a", weight: 1, stock: 3 },
      { id: "b", weight: 1, stock: null },
    ]
    const left = new Map<number, number>()
    const order = [
      { variant: 0, quantity: 2 },
      { variant: 1, quantity: 2 },
    ]

    expect(fitToStock(order, variants, left)).toEqual(order)
    expect(fitToStock(order, variants, left)).toEqual([
      { variant: 0, quantity: 1 },
      { variant: 1, quantity: 2 },
    ])
    expect(fitToStock([{ variant: 0, quantity: 1 }], variants, left)).toEqual([])
    expect(fitToStock([{ variant: 5, quantity: 1 }], variants, left)).toEqual([])
  })
})
