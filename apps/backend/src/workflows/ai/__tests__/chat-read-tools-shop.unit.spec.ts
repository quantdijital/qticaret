/* eslint-disable @typescript-eslint/require-await -- the fakes stand for async services */
import { MARKETPLACE_MODULE } from "../../../modules/marketplace"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import { marketplaceStatusTool } from "../chat-tools/marketplaces"
import { promotionsListTool } from "../chat-tools/promotions"
import { seoSummaryTool } from "../chat-tools/seo"
import { shippedAt, shippingDelaysTool } from "../chat-tools/shipping"
import { datasetNamed, modelText, readContext } from "./read-tools-context"

jest.mock("../../promotions/code-batch-reads", () => ({ promotionBoard: jest.fn() }))
jest.mock("../../marketplace/status", () => ({ readStatus: jest.fn() }))
jest.mock("../../../api/admin/seo/assessments/summary/read", () => ({ readSeoSummary: jest.fn() }))
jest.mock("../../../api/admin/dashboard/orders", () => ({
  MAX_ORDERS_READ: 5000,
  ordersBetween: jest.fn(),
}))
jest.mock("../../../lib/dashboard", () => ({
  ...jest.requireActual<object>("../../../lib/dashboard"),
  lifecycleOf: jest.fn((order: { stage: string }) => order.stage),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { promotionBoard } = require("../../promotions/code-batch-reads") as {
  promotionBoard: jest.Mock
}
const { readStatus } = require("../../marketplace/status") as { readStatus: jest.Mock }
const { readSeoSummary } = require("../../../api/admin/seo/assessments/summary/read") as {
  readSeoSummary: jest.Mock
}
const { ordersBetween } = require("../../../api/admin/dashboard/orders") as {
  ordersBetween: jest.Mock
}
/* eslint-enable @typescript-eslint/no-require-imports */

const DAY = 24 * 60 * 60 * 1000

describe("promotions_list", () => {
  it("lists the working codes with use and limit, and counts those ending soon", async () => {
    promotionBoard.mockResolvedValue({
      promotions: [
        {
          code: "KIS20",
          status: "active",
          used: 12,
          limit: 100,
          application_method: { type: "percentage", value: 20 },
          campaign: { ends_at: new Date(Date.now() + 2 * DAY).toISOString() },
        },
        { code: "TASLAK", status: "draft", used: 0, limit: null },
      ],
      batch_counts: {},
      limited: false,
    })
    const context = readContext({})

    const out = await promotionsListTool.run(context, { status: "active" })

    expect(out.model).toMatchObject({
      promotions_by_status: { active: 1, draft: 1 },
      active_ending_within_days: { days: 7, count: 1 },
    })
    expect(datasetNamed(context, "promotions")?.rows).toEqual([
      expect.objectContaining({ code: "KIS20", status: "Etkin", discount: "%20", used: 12 }),
    ])
    expect(promotionsListTool.input.safeParse({ status: "expired" }).success).toBe(false)
  })
})

describe("shipping_delays", () => {
  it("buckets waiting orders by days and lists the longest by number only", async () => {
    const now = Date.now()
    ordersBetween.mockResolvedValue({
      rows: [
        { id: "o1", display_id: 101, stage: "to_ship", created_at: new Date(now - 5 * DAY) },
        { id: "o2", display_id: 102, stage: "to_ship", created_at: new Date(now - 0.5 * DAY) },
        {
          id: "o3",
          display_id: 103,
          stage: "shipped",
          created_at: new Date(now - 12 * DAY),
          fulfillments: [{ shipped_at: new Date(now - 9 * DAY) }],
          shipping_address: { first_name: "Veli", address_1: "Atatürk Cad." },
          email: "veli@example.com",
        },
        { id: "o4", display_id: 104, stage: "delivered", created_at: new Date(now - DAY) },
      ],
      count: 4,
    })
    const context = readContext({})

    const out = await shippingDelaysTool.run(context, { late_after_days: 2, lookback_days: 60 })

    expect(out.model).toMatchObject({ to_ship: 2, to_ship_late: 1, shipped_not_delivered: 1 })
    expect(datasetNamed(context, "shipping_wait")?.rows).toEqual([
      { label: "0–1 gün", to_ship: 1, in_transit: 0 },
      { label: "2–3 gün", to_ship: 0, in_transit: 0 },
      { label: "4–7 gün", to_ship: 1, in_transit: 0 },
      { label: "8+ gün", to_ship: 0, in_transit: 1 },
    ])
    expect(datasetNamed(context, "longest_waiting_orders")?.rows[0]).toMatchObject({
      order: "#103",
      days: 9,
    })
    const text = modelText(out)
    for (const personal of ["Veli", "example.com", "Atatürk"]) {
      expect(text).not.toContain(personal)
    }
    expect(shippingDelaysTool.input.safeParse({ lookback_days: 365 }).success).toBe(false)
  })

  it("takes the latest parcel that was not cancelled", () => {
    const at = shippedAt({
      id: "o",
      display_id: 1,
      created_at: new Date(),
      status: "pending",
      currency_code: "try",
      fulfillments: [
        { shipped_at: "2026-12-01T10:00:00Z" },
        { shipped_at: "2026-12-03T10:00:00Z", canceled_at: "2026-12-03T11:00:00Z" },
      ],
    })
    expect(at?.toISOString()).toBe("2026-12-01T10:00:00.000Z")
  })
})

describe("marketplace_status", () => {
  it("reads only the channels that are on, with codes and counts, never the marketplace's text", async () => {
    readStatus.mockResolvedValue({
      state: "active",
      bound: "here",
      open_issues: 2,
      syncs: [
        { kind: "stock", stalled: true, last_error: "Müşteri Ayşe K. siparişi" },
        { kind: "orders", stalled: false, last_error: null },
      ],
    })
    const marketplace = {
      listMarketplaceIssues: jest.fn(async () => [
        { code: "barcode_missing", text: "Ayşe Kaya ayse@example.com" },
        { code: "barcode_missing" },
      ]),
      listMarketplaceOrders: jest.fn(async () => [
        { state: "open", remote_total: 150000 },
        { state: "cancelled", remote_total: 50000 },
      ]),
      listAndCountMarketplaceQuestions: jest.fn(async () => [[], 3]),
      listAndCountMarketplaceClaims: jest.fn(async () => [[], 1]),
    }
    const settings = {
      isFeatureEnabled: jest.fn(async (flag: string) => flag === "marketplaces.trendyol"),
    }
    const context = readContext({
      [PLATFORM_SETTINGS_MODULE]: settings,
      [MARKETPLACE_MODULE]: marketplace,
    })

    const out = await marketplaceStatusTool.run(context, { period: "30d" })

    expect(out.model).toMatchObject({ channels_on: ["trendyol"] })
    expect(datasetNamed(context, "marketplace_channels")?.rows).toEqual([
      {
        channel: "trendyol",
        state: "active",
        open_issues: 2,
        issue_codes: "barcode_missing (2)",
        stalled_syncs: "stock",
        orders: 1,
        sales: 1500,
        cancelled_orders: 1,
        questions_waiting: 3,
        claims_waiting: 1,
      },
    ])
    const text = modelText(out)
    for (const personal of ["Ayşe", "example.com"]) {
      expect(text).not.toContain(personal)
    }
    for (const call of marketplace.listMarketplaceIssues.mock.calls as unknown as unknown[][]) {
      expect((call[1] as { select: string[] }).select).toEqual(["code"])
    }
  })
})

describe("seo_summary", () => {
  it("gives the score, the grades and the weakest products", async () => {
    readSeoSummary.mockResolvedValue({
      products: 3,
      average: 61,
      grades: { excellent: 1, good: 0, needs_work: 1, poor: 1 },
      critical: 1,
      lowest: [
        { id: "prod_1", title: "Çakı", thumbnail: "https://x/y.jpg", score: 22, grade: "poor" },
      ],
    })
    const context = readContext({})

    const out = await seoSummaryTool.run(context, {})

    expect(out.model).toMatchObject({ average_score: 61, with_critical_finding: 1 })
    expect(datasetNamed(context, "weakest_seo_products")?.rows).toEqual([
      { title: "Çakı", score: 22, grade: "Zayıf" },
    ])
    expect(modelText(out)).not.toContain("https://")
  })
})
