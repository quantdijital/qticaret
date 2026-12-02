import { startFakeN11 } from "@qticaret/testing"
import type { FakeN11 } from "@qticaret/testing"
import { outcomeOf } from "../../listing"
import { moneyHolds } from "../../order-plan"
import { createN11Api } from "../client"
import type { N11Credentials } from "../credentials"
import { n11Listings } from "../listings"
import { remoteOrderOf } from "../orders"
import { n11StockPrice } from "../stock-price"
import { pollN11Task } from "../tasks"

/** PR #652 security review: O1 (a task refused later), O2 (a line's money), the key scan's cut. */

describe("N11 after the PR #652 review", () => {
  let fake: FakeN11
  let credentials: N11Credentials
  const api = () => createN11Api({ baseUrl: fake.url, http: { sleep: () => Promise.resolve() } })
  const item = { key: "K-1", quantity: 2, salePrice: 1000, listPrice: 1000, currency: "TRY" }

  beforeAll(async () => {
    fake = await startFakeN11()
    credentials = { appKey: fake.account.appKey, appSecret: fake.account.appSecret }
  })
  afterAll(() => fake.close())

  it("O1: a task refused after it was queued fails every line it carried, with N11's words", async () => {
    fake.products.rejectNextTask = ["Fiyat aralık dışında"]
    const { ref } = await n11StockPrice(api(), credentials).push([item])
    const poll = await pollN11Task(api(), credentials, ref ?? "")
    expect(poll.done).toBe(true)
    expect(outcomeOf(new Map(), poll, "K-1")).toEqual({
      key: "K-1",
      ok: false,
      issues: [
        { code: "rejected", transient: false, text: "Fiyat aralık dışında", severity: "error" },
      ],
    })
  })

  it("O1: a processed task whose lines name no stock code, or none at all, is not taken as done", async () => {
    fake.queue({
      status: 200,
      body: { status: "PROCESSED", skus: { content: [{ status: "FAIL" }], totalPages: 1 } },
    })
    expect(await pollN11Task(api(), credentials, "1")).toEqual({ done: false, items: [] })
    fake.queue({ status: 200, body: { status: "PROCESSED", skus: { content: [], totalPages: 1 } } })
    expect(await pollN11Task(api(), credentials, "1")).toEqual({ done: false, items: [] })
    fake.queue({ status: 200, body: { status: "SOMETHING_NEW" } })
    expect((await pollN11Task(api(), credentials, "1")).done).toBe(false)
  })

  const pkg = (line: Record<string, unknown>, totalAmount?: number) =>
    remoteOrderOf({
      orderNumber: "1",
      lines: [{ orderLineId: 1, quantity: 2, ...line }],
      ...(totalAmount === undefined ? {} : { totalAmount }),
    })

  it("O2: a line without a price is refused by the plan, never priced 0", () => {
    const [line] = pkg({ stockCode: "K" }).lines
    expect(line?.unitPrice).toBe(-1)
    expect(line && moneyHolds(line)).toBe(false)
    expect(line?.commissionAmount ?? null).toBeNull()
  })

  it("O2: the seller's (with its coupon) and N11's discounts, for the whole line, in kuruş", () => {
    const order = pkg({
      price: 100,
      totalSellerDiscountPrice: 10,
      sellerCouponDiscount: 2.5,
      mallDiscount: 5,
      commissionRate: 10,
    })
    expect(order.lines[0]).toMatchObject({
      unitPrice: 10_000,
      sellerDiscount: 1_250,
      marketplaceDiscount: 500,
      commissionAmount: 1_825,
    })
    expect(order.lines[0] && moneyHolds(order.lines[0])).toBe(true)
    // No package total: the lines' net
    expect(order.total).toBe(18_250)
    expect(pkg({ price: 1 }, -5).total).toBe(0)
  })

  it("stops a key scan cut before its last page rather than read the rest as new", async () => {
    fake.queue(
      ...Array.from({ length: 80 }, () => ({
        status: 200,
        body: { content: [], totalPages: 500 },
      }))
    )
    const keys = Array.from({ length: 11 }, (_, index) => `MISSING-${String(index)}`)
    const fast = createN11Api({
      baseUrl: fake.url,
      http: { sleep: () => Promise.resolve() },
      rateLimit: { limits: { products: 1000 } },
    })
    await expect(n11Listings(fast, credentials, null).read({ keys })).rejects.toThrow(
      "cut before its last page"
    )
  })
})
