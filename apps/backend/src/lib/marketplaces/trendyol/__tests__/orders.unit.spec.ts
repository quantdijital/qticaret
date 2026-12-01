import { fakeTrendyolOrders, ordersAnswer } from "@qticaret/testing"
import type { FakeTrendyolOrders } from "@qticaret/testing"
import type { TrendyolApi, TrendyolCall } from "../client"
import type { TrendyolCredentials } from "../credentials"
import { TRENDYOL_ORDER_WINDOW_MS, trendyolOrders } from "../orders"

const credentials: TrendyolCredentials = {
  sellerId: "100000",
  apiKey: "unit-key-0000",
  apiSecret: "unit-secret-0000",
  testMode: false,
}

/** An API answering from the fake packages, through each call's own schema. */
function apiOver(state: FakeTrendyolOrders) {
  const queries: URLSearchParams[] = []
  const request = jest.fn((_c: unknown, group: unknown, call: TrendyolCall<unknown>) => {
    expect(group).toBe("orders")
    const url = new URL(`http://fake/integration/${(call.path as string[]).join("/")}`)
    for (const [key, value] of Object.entries(call.query ?? {})) {
      url.searchParams.set(key, String(value))
    }
    queries.push(url.searchParams)
    const answer = ordersAnswer(state, call.method ?? "GET", url, credentials.sellerId)
    if (answer?.status !== 200) {
      return Promise.reject(new Error(`unexpected ${url.pathname}`))
    }
    return Promise.resolve(call.schema.parse(answer.body))
  })
  return { api: { request } as unknown as TrendyolApi, queries }
}

const HOUR = 60 * 60 * 1000

describe("trendyolOrders", () => {
  it("reads a package as the shared order: kuruş, discounts per line, stage, no buyer e-mail or TCKN", async () => {
    const state = fakeTrendyolOrders()
    const pkg = state.add([
      { barcode: "B1", quantity: 2, amount: 149.9, discount: 10, tyDiscount: 5 },
    ])
    const { api, queries } = apiOver(state)
    const page = await trendyolOrders(api, credentials).fetchOrders({
      since: new Date(Date.now() - HOUR),
      until: new Date(Date.now() + HOUR),
    })
    expect(queries[0]?.get("orderByField")).toBe("PackageLastModifiedDate")
    expect(page.truncated).toBe(false)
    const order = page.items[0]
    expect(order).toMatchObject({
      remoteOrderNumber: pkg.orderNumber,
      remotePackageId: String(pkg.id),
      stage: "created",
      currency: "TRY",
      total: 26_980,
      buyerKind: "individual",
    })
    expect(order?.lines[0]).toMatchObject({
      barcode: "B1",
      quantity: 2,
      unitPrice: 14_990,
      sellerDiscount: 2_000,
      marketplaceDiscount: 1_000,
      commissionRate: 15,
      commissionAmount: Math.round((26_980 * 15) / 100),
      vatRate: 20,
    })
    expect(order?.shippingAddress).toMatchObject({ city: "İstanbul", countryCode: "tr" })
    expect(JSON.stringify(order)).not.toMatch(/trendyolmail|11111111111/)
  })

  it("cuts a window past two weeks and says it was truncated", async () => {
    const { api, queries } = apiOver(fakeTrendyolOrders())
    const since = new Date(Date.now() - 20 * 24 * HOUR)
    const page = await trendyolOrders(api, credentials).fetchOrders({ since, until: new Date() })
    expect(page.truncated).toBe(true)
    expect(Number(queries[0]?.get("endDate")) - since.getTime()).toBe(TRENDYOL_ORDER_WINDOW_MS)
  })

  it("pages with a cursor and reads an order by its number, its newest package", async () => {
    const state = fakeTrendyolOrders()
    for (let index = 0; index < 201; index++) {
      state.add([{ barcode: `B${String(index)}`, amount: 10 }])
    }
    const { api } = apiOver(state)
    const orders = trendyolOrders(api, credentials)
    const window = { since: new Date(Date.now() - HOUR), until: new Date(Date.now() + HOUR) }
    const first = await orders.fetchOrders(window)
    expect(first.items).toHaveLength(200)
    expect(first.cursor).toBe("1")
    const second = await orders.fetchOrders({ ...window, cursor: String(first.cursor) })
    expect(second.items).toHaveLength(1)
    expect(second.cursor).toBeUndefined()

    const split = state.add([
      { barcode: "X1", amount: 10 },
      { barcode: "X2", amount: 20 },
    ])
    const moved = state.split(split.id, [Number(split.lines[1]?.id)])
    const read = await orders.getOrder(split.orderNumber)
    expect(read?.remotePackageId).toBe(String(moved.id))
    // Every package of a split, latest changed first (review O1)
    const whole = await orders.getOrderPackages(split.orderNumber)
    expect(whole.map((pkg) => pkg.remotePackageId)).toEqual([String(moved.id), String(split.id)])
    expect(whole.flatMap((pkg) => pkg.lines)).toHaveLength(2)
    await expect(orders.fetchOrders({ ...window, cursor: "x" })).rejects.toThrow(/cursor/)
  })
})
