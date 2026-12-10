/* eslint-disable @typescript-eslint/require-await -- the fakes stand for async services */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { RETURN_REQUESTS_MODULE } from "../../../modules/return-requests"
import { PRODUCT_QA_MODULE } from "../../../modules/product-qa"
import { PRODUCT_REVIEWS_MODULE } from "../../../modules/product-reviews"
import { CHAT_READ_TOOLS, chatToolsFor } from "../chat-tools"
import { abandonedCartsTool } from "../chat-tools/carts"
import { ordersByProvinceTool, provinceKey } from "../chat-tools/provinces"
import { returnsReportTool } from "../chat-tools/returns"
import { reviewsSummaryTool } from "../chat-tools/reviews"
import { datasetNamed, modelText, readContext } from "./read-tools-context"

jest.mock("../../../api/admin/cart-reminders/summary/read", () => ({
  REMINDER_SUMMARY_DAYS: 30,
  readCartReminderSummary: jest.fn(async () => ({ sent: 10, returned: 4, ordered: 2 })),
}))

jest.mock("../../../api/admin/dashboard/orders", () => ({
  MAX_ORDERS_READ: 5000,
  ordersBetween: jest.fn(),
}))

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ordersBetween } = require("../../../api/admin/dashboard/orders") as {
  ordersBetween: jest.Mock
}

const NEW_TOOLS = [
  "returns_report",
  "abandoned_carts_report",
  "reviews_summary",
  "promotions_list",
  "shipping_delays",
  "orders_by_province",
  "marketplace_status",
  "seo_summary",
]

/** adr/0093 Ek 2026-12-07: the second set of read tools. */
describe("chat read tools (2): roles and inputs", () => {
  const sold = new Set(CHAT_READ_TOOLS.flatMap((tool) => tool.anyFlag ?? []))
  const ids = (role: "owner" | "operations" | "readonly", features = sold) =>
    chatToolsFor(role, features).map((tool) => tool.id)

  it("lists every new tool for the owner", () => {
    expect(ids("owner")).toEqual(expect.arrayContaining(NEW_TOOLS))
  })

  it("keeps the abandoned carts from a read-only member, as their route does", () => {
    expect(ids("readonly")).not.toContain("abandoned_carts_report")
    expect(ids("operations")).toContain("abandoned_carts_report")
    expect(ids("readonly")).toEqual(expect.arrayContaining(["returns_report", "reviews_summary"]))
  })

  it("shows the marketplace tool only while a channel is sold", () => {
    expect(ids("owner", new Set())).not.toContain("marketplace_status")
    expect(ids("owner", new Set(["marketplaces.n11"]))).toContain("marketplace_status")
  })

  it.each(NEW_TOOLS)("%s takes no field it does not name", (id) => {
    const tool = CHAT_READ_TOOLS.find((each) => each.id === id)
    expect(tool?.input.safeParse({ sql: "select 1" }).success).toBe(false)
  })

  it("bounds the province list and refuses a half range", async () => {
    expect(ordersByProvinceTool.input.safeParse({ limit: 82 }).success).toBe(false)
    const out = await ordersByProvinceTool.run(readContext({}), { from: "2026-11-01", limit: 15 })
    expect(out.model).toMatchObject({ error: "invalid_range" })
  })
})

describe("returns_report", () => {
  it("counts by the closed reason and never passes the shopper's note", async () => {
    const list = jest
      .fn()
      .mockResolvedValueOnce([
        [
          {
            order_id: "order_1",
            customer_id: "cus_1",
            kind: "return",
            status: "refunded",
            reason: "damaged",
            note: "Ayşe Yılmaz ayse@example.com 0532 111 22 33",
            refund_amount: 125050,
            items: [{ line_item_id: "li_1", quantity: 2 }],
          },
          {
            order_id: "order_1",
            kind: "exchange",
            status: "requested",
            reason: "size_issue",
            refund_amount: null,
            items: [{ line_item_id: "li_1", quantity: 1 }],
          },
        ],
        2,
      ])
      .mockResolvedValueOnce([[], 1])
    const graph = jest.fn(async () => ({
      data: [
        {
          id: "order_1",
          items: [{ id: "li_1", product_id: "prod_1", product_title: "Şef Bıçağı" }],
        },
      ],
    }))
    const context = readContext({
      [RETURN_REQUESTS_MODULE]: { listAndCountReturnRequests: list },
      [ContainerRegistrationKeys.QUERY]: { graph },
    })

    const out = await returnsReportTool.run(context, { period: "30d" })

    expect(out.model).toMatchObject({
      requests: { current: 2, previous: 1, change_percent: 100 },
      returns: 1,
      exchanges: 1,
      refunded_total: 1250.5,
    })
    const [, options] = list.mock.calls[0] as [unknown, { select: string[] }]
    expect(options.select).not.toContain("note")
    const text = modelText(out)
    for (const personal of ["example.com", "Ayşe", "cus_1", "0532"]) {
      expect(text).not.toContain(personal)
    }
    expect(datasetNamed(context, "most_returned_products")?.rows).toEqual([
      { title: "Şef Bıçağı", units: 3, requests: 2 },
    ])
    expect(datasetNamed(context, "return_reasons")?.rows).toEqual(
      expect.arrayContaining([{ label: "Hasarlı geldi", count: 1 }])
    )
  })
})

describe("abandoned_carts_report", () => {
  it("sums with one bound query and adds the reminders' counts", async () => {
    const raw = jest.fn(async () => ({
      rows: [{ currency: "TRY", carts: 3, signed_in: 1, lines_value: "1250.555" }],
    }))
    const context = readContext({ [ContainerRegistrationKeys.PG_CONNECTION]: { raw } })

    const out = await abandonedCartsTool.run(context, {})

    const [sql, bindings] = raw.mock.calls[0] as unknown as [string, unknown[]]
    // What it selects: counts and sums, no shopper column (the conditions are the list's own)
    expect(sql.split("FROM cart c")[0]).not.toMatch(/email|phone|first_name|address/i)
    expect(bindings).toHaveLength(2)
    expect(bindings.every((value) => value instanceof Date)).toBe(true)
    expect(out.model).toMatchObject({
      carts: 3,
      reminders: { sent: 10, returned: 4, ordered: 2, ordered_percent: 20 },
    })
    expect(datasetNamed(context, "abandoned_carts_by_currency")?.rows[0]).toMatchObject({
      lines_value: 1250.56,
    })
  })
})

describe("reviews_summary", () => {
  it("gives stars and counts with product titles, never a review's words", async () => {
    const counts = [4, 2, 3, 1]
    const reviews = {
      listAndCountProductReviews: jest.fn(async () => [[], counts.shift() ?? 0]),
      approvedRatingCounts: jest.fn(async () => [
        { product_id: "prod_1", rating: 5, count: 3 },
        { product_id: "prod_2", rating: 1, count: 1 },
      ]),
      listProductRatings: jest.fn(async () => [
        { product_id: "prod_1", review_count: 3, rating_total: 15 },
        { product_id: "prod_2", review_count: 2, rating_total: 3 },
      ]),
    }
    const qa = { listAndCountProductQuestions: jest.fn(async () => [[], 5]) }
    const graph = jest.fn(async () => ({
      data: [
        { id: "prod_1", title: "Bileği Taşı" },
        { id: "prod_2", title: "Ekmek Bıçağı" },
      ],
    }))
    const context = readContext({
      [PRODUCT_REVIEWS_MODULE]: reviews,
      [PRODUCT_QA_MODULE]: qa,
      [ContainerRegistrationKeys.QUERY]: { graph },
    })

    const out = await reviewsSummaryTool.run(context, { period: "7d" })

    expect(out.model).toMatchObject({
      new_reviews: { current: 4, previous: 2 },
      as_of_now: {
        reviews_awaiting_moderation: 3,
        low_reviews_without_reply: 1,
        approved_reviews: 4,
        average_stars: 4,
        questions_awaiting_moderation: 5,
      },
    })
    expect(datasetNamed(context, "lowest_rated_products")?.rows[0]).toEqual({
      product: "Ekmek Bıçağı",
      average: 1.5,
      reviews: 2,
    })
    for (const call of reviews.listAndCountProductReviews.mock.calls as unknown as unknown[][]) {
      expect((call[1] as { select: string[] }).select).toEqual(["id"])
    }
  })
})

describe("orders_by_province", () => {
  it("counts per province only, masks what reads as contact data, fits the budget", async () => {
    const order = (province: string | null, total = "100.00") => ({
      status: "completed",
      currency_code: "try",
      total,
      shipping_address: { province, city: "Kadıköy", address_1: "Moda Cad. 5", first_name: "Ali" },
    })
    ordersBetween.mockResolvedValue({
      rows: [
        order("İstanbul"),
        order("istanbul ", "50.00"),
        order("İSTANBUL"),
        order("Ankara"),
        order("ali@example.com"),
        { ...order("İzmir"), status: "canceled" },
        { ...order(null), shipping_address: null },
        ...Array.from({ length: 60 }, (_, index) => order(`İl ${String(index)}`)),
      ],
      count: 67,
    })
    const context = readContext({}, { resultBudget: 400 })

    const out = await ordersByProvinceTool.run(context, { period: "30d", limit: 81 })

    const text = modelText(out)
    expect(out.model).toMatchObject({ orders: 66, orders_without_address: 1 })
    const kept = datasetNamed(context, "orders_by_province")?.rows ?? []
    expect(kept[0]).toMatchObject({ province: "İstanbul", orders: 3, sales: 250 })
    for (const personal of ["example.com", "Moda", "Ali", "Kadıköy"]) {
      expect(text).not.toContain(personal)
    }
    // PR #707 review: what reads as contact data is not kept in the stored table either
    expect(JSON.stringify(kept)).not.toContain("example.com")
    // The budget cut the rows the model sees; the panel keeps them all
    const view = (out.model as { datasets: { rows: unknown[]; row_count: number }[] }).datasets[0]
    expect(view?.rows.length).toBeLessThan(view?.row_count ?? 0)
  })

  it("does not name a province with fewer than three orders to the model (PR #707 review)", async () => {
    const order = (province: string) => ({
      status: "completed",
      currency_code: "try",
      total: "100.00",
      shipping_address: { province, city: "Merkez" },
    })
    ordersBetween.mockResolvedValue({
      rows: [order("İstanbul"), order("İstanbul"), order("İstanbul"), order("Ardahan")],
      count: 4,
    })
    const context = readContext({})

    const out = await ordersByProvinceTool.run(context, { period: "30d", limit: 15 })

    const text = modelText(out)
    expect(text).toContain("İstanbul")
    expect(text).not.toContain("Ardahan")
    // The table the person sees names it: the data is theirs
    const kept = datasetNamed(context, "orders_by_province")?.rows ?? []
    expect(kept.map((row) => row["province"])).toEqual(["İstanbul", "Ardahan"])
  })

  it("falls back to the city when no province was given", () => {
    const base = { status: "completed", currency_code: "try", total: "1.00" }
    expect(provinceKey({ ...base, shipping_address: { province: " ", city: "Bursa" } })).toEqual({
      key: "bursa",
      label: "Bursa",
    })
  })
})
