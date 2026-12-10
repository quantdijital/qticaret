import { digestOrders, sourceWeeks, topVariants } from "../digest"
import type { DigestOrder } from "../digest"

const FROM = new Date("2026-11-27T21:00:00Z")
const BEFORE = "2026-11-24T10:00:00Z"
const AFTER = "2026-11-30T10:00:00Z"

const order = (id: string, at: string, more: Partial<DigestOrder> = {}): DigestOrder => ({
  id,
  created_at: at,
  status: "completed",
  currency_code: "try",
  total: "100.00",
  customer_id: `cus_${id}`,
  cart: { id: `cart_${id}` },
  items: [
    {
      product_id: "p1",
      product_title: "Şef bıçağı",
      variant_id: "v1",
      quantity: 2,
      total: "100.00",
    },
  ],
  payment_collections: [{ payments: [{ provider_id: "pp_paytr_paytr" }] }],
  ...more,
})

describe("two weeks of orders summed for the rules", () => {
  it("splits revenue, orders, products, methods, carts and buyers by week", () => {
    const digest = digestOrders(
      [
        order("a", BEFORE),
        order("b", AFTER, { total: "250.50" }),
        order("c", AFTER, {
          payment_collections: [{ payments: [{ provider_id: "pp_system_default" }] }],
        }),
      ],
      FROM
    )
    expect(digest.current).toEqual({ sales: 350.5, orders: 2 })
    expect(digest.previous).toEqual({ sales: 100, orders: 1 })
    expect(digest.products).toEqual([
      { product_id: "p1", title: "Şef bıçağı", current: 200, previous: 100 },
    ])
    expect(digest.variants.get("v1")).toEqual({ units: 6, product_id: "p1", title: "Şef bıçağı" })
    expect([...digest.payments.current]).toEqual([
      ["paytr", 1],
      ["system", 1],
    ])
    expect(digest.carts).toEqual({ current: ["cart_b", "cart_c"], previous: ["cart_a"] })
    expect(digest.buyers).toEqual({ current: ["cus_b", "cus_c"], previous: ["cus_a"] })
    expect(digest.week_orders).toBe(2)
  })

  it("counts canceled and foreign-currency orders for the return rate only", () => {
    const digest = digestOrders(
      [
        order("a", AFTER, { status: "canceled" }),
        order("b", AFTER, { currency_code: "usd" }),
        order("c", AFTER, { customer_id: null, cart: null, items: null }),
      ],
      FROM
    )
    expect(digest.current).toEqual({ sales: 100, orders: 1 })
    expect(digest.week_orders).toBe(3)
    expect(digest.buyers.current).toEqual([])
    expect(digest.products).toEqual([])
  })

  it("counts orders by their cart's source and ranks variants by units", () => {
    const sources = new Map([["cart_a", "google"]])
    expect(sourceWeeks({ current: ["cart_a", "cart_b"], previous: [] }, sources)).toEqual({
      current: new Map([
        ["google", 1],
        ["unknown", 1],
      ]),
      previous: new Map(),
    })
    const variants = new Map([
      ["v1", { units: 2, product_id: "p1", title: "a" }],
      ["v2", { units: 9, product_id: "p2", title: "b" }],
    ])
    expect(topVariants(variants, 1)).toEqual([
      { variant_id: "v2", units: 9, product_id: "p2", title: "b" },
    ])
  })
})
