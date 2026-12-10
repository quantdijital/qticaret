import { ledgerSumsOf } from "../../../modules/ai-credits/service-usage"
import { aiCreditsIn } from "../../../workflows/modules"
import { aiCreditSettingsOf } from "../platform-settings"
import { monthlyGrantOf } from "../rollover"
import { usageStatementOf } from "../statement"
import { statementCsv } from "../statement-csv"

jest.mock("../../../workflows/modules", () => ({ aiCreditsIn: jest.fn() }))
jest.mock("../platform-settings", () => ({ aiCreditSettingsOf: jest.fn() }))
jest.mock("../rollover", () => ({ monthlyGrantOf: jest.fn() }))

const now = new Date("2026-12-10T09:00:00.000Z")
const container = { resolve: jest.fn() }

const group = (key: string, change: Record<string, number | string | null> = {}) => ({
  key,
  model: null,
  operations: 0,
  released: 0,
  calls: 0,
  credits: 0,
  input_tokens: 0,
  output_tokens: 0,
  images: 0,
  estimated_cost_micros: 0,
  ...change,
})

function given(usage: Partial<Record<string, unknown>> = {}, grant = 0) {
  const credits = {
    usageOf: jest.fn().mockResolvedValue({
      ledger: ledgerSumsOf(undefined),
      byTask: [],
      byModel: [],
      byDay: [],
      moves: [],
      orders: [],
      ...usage,
    }),
    ledgerBalanceAt: jest
      .fn<Promise<{ plan: number; purchased: number }>, [string, Date]>()
      .mockResolvedValue({ plan: 0, purchased: 0 }),
  }
  jest.mocked(aiCreditsIn).mockReturnValue(credits as never)
  jest.mocked(aiCreditSettingsOf).mockResolvedValue({ creditValueMicros: 10_000 } as never)
  jest.mocked(monthlyGrantOf).mockResolvedValue(grant)
  return credits
}

/** docs/23: one shop's month as the owner reads it. */
describe("usageStatementOf", () => {
  it("answers an empty shop with zeros, never a missing field", async () => {
    given()
    const statement = await usageStatementOf(container, "ten_a", undefined, now)
    expect(statement).toMatchObject({
      period: "2026-12",
      current: true,
      credit_value_micros: 10_000,
      totals: {
        operations: 0,
        credits_charged: { plan: 0, purchased: 0, total: 0 },
        credits_net: { total: 0 },
        estimated_cost_micros: 0,
        sale_value_micros: 0,
        margin_micros: 0,
      },
      allowance: { allowance: 0, used: 0, used_ratio: null },
      would_be_invoice: { credits: 0, value_micros: 0, informational: true },
      by_task: [],
      purchases: [],
      moves: [],
      balance: { opening: { total: 0 }, closing: { total: 0 } },
    })
  })

  it("counts given-back credits apart and charges only what was kept", async () => {
    given(
      {
        ledger: ledgerSumsOf({
          spent_plan: "90",
          spent_purchased: "30",
          back_plan: "10",
          back_purchased: "5",
          granted_plan: "100",
        }),
        byTask: [
          group("seo_title", {
            operations: 3,
            released: 1,
            calls: 4,
            credits: 20,
            estimated_cost_micros: 50_000,
          }),
          group("image", { operations: 2, credits: 85, estimated_cost_micros: 1_000_000 }),
        ],
      },
      500
    )
    const statement = await usageStatementOf(container, "ten_a", "2026-12", now)
    expect(statement.totals).toMatchObject({
      operations: 5,
      released_operations: 1,
      calls: 4,
      credits_charged: { plan: 90, purchased: 30, total: 120 },
      credits_given_back: { plan: 10, purchased: 5, total: 15 },
      credits_net: { plan: 80, purchased: 25, total: 105 },
      estimated_cost_micros: 1_050_000,
      // 105 credits at 0.01 USD: 1.05 USD, the cost taken off
      sale_value_micros: 1_050_000,
      margin_micros: 0,
      purchased_value_micros: 250_000,
    })
    // The month's own grant (100) counts, not the package's grant today (500)
    expect(statement.allowance).toEqual({
      monthly_grant_now: 500,
      granted_in_period: 100,
      allowance: 100,
      used: 80,
      used_ratio: 0.8,
    })
    expect(statement.would_be_invoice).toMatchObject({ credits: 5, value_micros: 50_000 })
    expect(statement.by_task[1]).toMatchObject({
      task: "image",
      sale_value_micros: 850_000,
      margin_micros: -150_000,
    })
  })

  it("reads the balances at the month's first instant and at its end (now for this month)", async () => {
    const credits = given()
    await usageStatementOf(container, "ten_a", "2026-11", now)
    expect(credits.ledgerBalanceAt.mock.calls.map((call) => call[1].toISOString())).toEqual([
      "2026-10-31T21:00:00.000Z",
      "2026-11-30T21:00:00.000Z",
    ])
    credits.ledgerBalanceAt.mockClear()
    await usageStatementOf(container, "ten_a", undefined, now)
    expect(credits.ledgerBalanceAt.mock.calls[1]?.[1].getTime()).toBe(now.getTime() + 1)
  })

  it("leaves a past month without a grant at none, whatever the package gives today", async () => {
    given({}, 500)
    const statement = await usageStatementOf(container, "ten_a", "2026-10", now)
    expect(statement.allowance).toMatchObject({ allowance: 0, used_ratio: null })
  })
})

describe("statementCsv", () => {
  it("writes one table with a section column, money in USD, and typed text kept as text", async () => {
    given({
      byTask: [group("seo_title", { operations: 1, credits: 2, estimated_cost_micros: 1_234 })],
      moves: [
        {
          id: "aient_1",
          kind: "adjust",
          amount: -5,
          bucket: "purchased",
          grant_ref: null,
          note: '=HYPERLINK("x"), "fix"',
          actor: "user_1",
          created_at: new Date("2026-12-02T10:00:00.000Z"),
        },
      ],
    })
    const statement = await usageStatementOf(container, "ten_a", undefined, now)
    const csv = statementCsv(statement, { id: "ten_a", name: "Bıçak, Ltd.", shop_no: "1001" })
    const lines = csv.slice(1).split("\r\n")
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(lines[0]).toMatch(/^section,key,detail,operations,/)
    expect(lines[1]).toBe('summary,shop,"Bıçak, Ltd.",,,,,,,,,,,,,,1001 ten_a')
    expect(csv).toContain("task,seo_title,,1,0,2,0.001234,0.02,0.018766,,")
    expect(csv).toContain("summary,credits_net,plan+purchased,,,0,0.001234,0,-0.001234,")
    // A negative number stays a number; a note that starts a formula is quoted text
    expect(csv).toContain(`move,adjust,purchased,,,-5,`)
    expect(csv).toContain(`"'=HYPERLINK(""x""), ""fix"""`)
    expect(csv.endsWith("\r\n")).toBe(true)
  })
})
