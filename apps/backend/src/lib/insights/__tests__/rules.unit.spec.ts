import { INSIGHT_RULES, PART_ROUTES, insightsOf, rankInsights } from ".."
import {
  basketRule,
  ordersRule,
  productDropRule,
  productSurgeRule,
  salesRule,
} from "../rules-sales"
import {
  idleStockRule,
  paymentShiftRule,
  returningShiftRule,
  returnsRule,
  sourceShiftRule,
  stockCoverRule,
  zeroSearchRule,
} from "../rules-shop"
import type { InsightInput, Ranked } from "../types"

const week = (sales: number, orders: number) => ({ sales, orders })
const sales = (
  current: [number, number],
  previous: [number, number],
  products: NonNullable<InsightInput["sales"]>["products"] = []
): InsightInput => ({
  sales: { current: week(...current), previous: week(...previous), products },
})

describe("the sales rules", () => {
  it("tells revenue falling and rising past 20%, with the two weeks' amounts", () => {
    expect(salesRule(sales([7_000, 20], [10_000, 25]))).toMatchObject({
      key: "sales_down",
      severity: "warn",
      facts: { change: -0.3, current: 7_000, previous: 10_000, days: 7 },
      question_key: "sales_down",
    })
    expect(salesRule(sales([13_000, 30], [10_000, 25]))).toMatchObject({
      key: "sales_up",
      severity: "good",
    })
    // 15% is a normal week
    expect(salesRule(sales([8_500, 20], [10_000, 25]))).toBeNull()
  })

  it("leaves a small shop's weeks alone", () => {
    expect(salesRule(sales([100, 1], [1_500, 4]))).toBeNull()
    expect(salesRule(sales([100, 1], [5_000, 3]))).toBeNull()
    expect(salesRule({})).toBeNull()
  })

  it("tells the order count and average basket moving, each from enough orders", () => {
    expect(ordersRule(sales([10_000, 14], [10_000, 20]))).toMatchObject({
      key: "orders_down",
      facts: { current: 14, previous: 20 },
    })
    expect(ordersRule(sales([10_000, 14], [10_000, 9]))).toBeNull()
    expect(basketRule(sales([12_000, 10], [10_000, 10]))).toMatchObject({
      key: "basket_up",
      severity: "good",
      facts: { current: 1_200, previous: 1_000 },
    })
    // A smaller basket is worth knowing, not alarming
    expect(basketRule(sales([8_000, 10], [10_000, 10]))?.severity).toBe("info")
    expect(basketRule(sales([8_000, 9], [10_000, 10]))).toBeNull()
  })

  it("names the product that grew or fell most in lira, past its floor", () => {
    const products = [
      { product_id: "p1", title: "Şef bıçağı", current: 3_000, previous: 1_000 },
      { product_id: "p2", title: "Masat", current: 900, previous: 500 },
      { product_id: "p3", title: "Bileği taşı", current: 200, previous: 2_000 },
      { product_id: "p4", title: "Önlük", current: 5_000, previous: 100 },
    ]
    const input = sales([10_000, 20], [10_000, 20], products)
    expect(productSurgeRule(input)).toMatchObject({
      key: "product_surge",
      severity: "good",
      facts: { product_id: "p1", title: "Şef bıçağı", change: 2, current: 3_000 },
    })
    expect(productDropRule(input)).toMatchObject({
      key: "product_drop",
      severity: "warn",
      facts: { product_id: "p3", change: -0.9 },
    })
    expect(productSurgeRule(sales([1, 1], [1, 1], products.slice(3)))).toBeNull()
  })
})

describe("the shop rules", () => {
  it("warns of the best seller whose stock lasts fewest days, under a week", () => {
    const variant = (title: string, available: number, sold: number) => ({
      product_id: `p_${title}`,
      title,
      variant_title: "M",
      available,
      sold,
    })
    expect(
      stockCoverRule({
        cover: [variant("a", 10, 14), variant("b", 3, 28), variant("c", 0, 50), variant("d", 1, 2)],
      })
    ).toMatchObject({
      key: "stock_cover",
      severity: "warn",
      facts: { product_id: "p_b", available: 3, cover_days: 1, per_day: 2 },
    })
    // Ten days of cover is no warning
    expect(stockCoverRule({ cover: [variant("a", 10, 14)] })).toBeNull()
  })

  it("tells idle stock past its value and share", () => {
    const idle = { value: 40_000, idle_value: 12_000, idle_items: 9, idle_days: 90 }
    expect(idleStockRule({ idle })).toMatchObject({
      key: "idle_stock",
      facts: { idle_value: 12_000, share: 0.3, items: 9, idle_days: 90 },
    })
    expect(idleStockRule({ idle: { ...idle, value: 100_000 } })).toBeNull()
    expect(idleStockRule({ idle: { ...idle, idle_value: 4_000, value: 5_000 } })).toBeNull()
  })

  it("warns when return requests run well above the weeks before", () => {
    const returns = (requests: number, orders: number, norm: [number, number]) => ({
      returns: {
        current: { requests, orders },
        norm: { requests: norm[0], orders: norm[1] },
      },
    })
    expect(returnsRule(returns(6, 40, [8, 160]))).toMatchObject({
      key: "returns_up",
      severity: "warn",
      facts: { requests: 6, rate: 0.15, norm: 0.05, weeks: 4 },
    })
    // Its own norm: a shop that always sees 15% is not warned
    expect(returnsRule(returns(6, 40, [24, 160]))).toBeNull()
    expect(returnsRule(returns(2, 10, [1, 160]))).toBeNull()
    expect(returnsRule(returns(6, 40, [0, 10]))).toBeNull()
  })

  it("names the searches that found nothing, as plain short lines", () => {
    const found = zeroSearchRule({
      search: {
        searches: 200,
        zero_results: 20,
        terms: [
          { term: "  şam\n çeliği ", zero_results: 9 },
          { term: "x".repeat(60), zero_results: 6 },
          { term: "kılıf", zero_results: 3 },
          { term: "dördüncü", zero_results: 2 },
        ],
      },
    })
    expect(found).toMatchObject({
      key: "search_zero",
      facts: { zero_results: 20, share: 0.1 },
    })
    const terms = found?.facts["terms"] as string[]
    expect(terms).toHaveLength(3)
    expect(terms[0]).toBe("şam çeliği")
    expect(terms[1]).toHaveLength(40)
    expect(zeroSearchRule({ search: { searches: 10, zero_results: 4, terms: [] } })).toBeNull()
  })

  it("tells a payment method's or source's share moving, never `unknown`'s", () => {
    const counts = (entries: [string, number][]) => new Map(entries)
    const payments = {
      current: counts([
        ["paytr", 10],
        ["bank-transfer", 20],
      ]),
      previous: counts([
        ["paytr", 20],
        ["bank-transfer", 5],
        ["cod", 5],
      ]),
    }
    expect(paymentShiftRule({ payments })).toMatchObject({
      key: "payment_shift",
      facts: { name: "bank-transfer", share: 0.667, previous: 0.167 },
    })
    const sources = {
      current: counts([
        ["unknown", 30],
        ["google", 10],
      ]),
      previous: counts([
        ["unknown", 10],
        ["google", 10],
      ]),
    }
    expect(sourceShiftRule({ sources })).toMatchObject({
      key: "source_shift",
      facts: { name: "google", share: 0.25, previous: 0.5 },
    })
    expect(
      paymentShiftRule({ payments: { ...payments, previous: counts([["paytr", 5]]) } })
    ).toBeNull()
  })

  it("tells returning buyers' share moving, by counts only", () => {
    const buyers = (now: [number, number], before: [number, number]) => ({
      buyers: {
        current: { buyers: now[0], returning: now[1] },
        previous: { buyers: before[0], returning: before[1] },
      },
    })
    expect(returningShiftRule(buyers([20, 12], [20, 4]))).toMatchObject({
      key: "returning_up",
      facts: { share: 0.6, previous: 0.2, buyers: 20 },
      question_key: "buyers_shift",
    })
    expect(returningShiftRule(buyers([20, 2], [20, 10]))?.key).toBe("new_buyers_up")
    expect(returningShiftRule(buyers([10, 9], [20, 2]))).toBeNull()
  })
})

describe("ranking and parts", () => {
  const insight = (key: string, severity: Ranked["severity"], weight: number): Ranked => ({
    key,
    severity,
    facts: {},
    question_key: key,
    weight,
  })

  it("puts warnings first, then the biggest change, at most six, without the weight", () => {
    const ranked = rankInsights([
      insight("idle_stock", "info", 0.9),
      insight("sales_up", "good", 0.3),
      insight("product_drop", "warn", 0.6),
      insight("stock_cover", "warn", 0.8),
      insight("basket_up", "good", 0.5),
      insight("payment_shift", "info", 0.2),
      insight("search_zero", "info", 0.1),
    ])
    expect(ranked.map((row) => row.key)).toEqual([
      "stock_cover",
      "product_drop",
      "basket_up",
      "sales_up",
      "idle_stock",
      "payment_shift",
    ])
    expect(ranked[0]).not.toHaveProperty("weight")
  })

  it("drops the order count moving the way revenue does, keeps it moving against it", () => {
    const keys = (found: Ranked[]) => rankInsights(found).map((row) => row.key)
    expect(keys([insight("sales_down", "warn", 0.3), insight("orders_down", "warn", 0.3)])).toEqual(
      ["sales_down"]
    )
    expect(keys([insight("sales_down", "warn", 0.3), insight("orders_up", "good", 0.3)])).toEqual([
      "sales_down",
      "orders_up",
    ])
  })

  it("runs only the parts given, and names a report for every part", () => {
    const input = sales([5_000, 20], [10_000, 40])
    expect(insightsOf(input).map((row) => row.key)).toEqual(["sales_down"])
    expect(insightsOf({})).toEqual([])
    for (const rule of INSIGHT_RULES) {
      expect(PART_ROUTES[rule.part]).toMatch(/^\/admin\/reports\//)
    }
  })
})
