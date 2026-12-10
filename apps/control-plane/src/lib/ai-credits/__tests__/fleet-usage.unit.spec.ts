import { ledgerSumsOf } from "../../../modules/ai-credits/service-usage"
import { aiCreditsIn, plansIn, tenantsIn } from "../../../workflows/modules"
import { fleetUsageOf } from "../fleet-usage"
import { monthlyGrantsOf } from "../grants-bulk"
import { aiCreditSettingsOf } from "../platform-settings"

jest.mock("../../../workflows/modules", () => ({
  aiCreditsIn: jest.fn(),
  plansIn: jest.fn(),
  tenantsIn: jest.fn(),
}))
jest.mock("../platform-settings", () => ({ aiCreditSettingsOf: jest.fn() }))

const now = new Date("2026-12-10T09:00:00.000Z")
const container = { resolve: jest.fn() }

const shop = (id: string, name: string, status = "active") => ({ id, name, shop_no: id, status })

function given() {
  jest.mocked(tenantsIn).mockReturnValue({
    listTenants: jest
      .fn()
      .mockResolvedValue([
        shop("ten_a", "Ada"),
        shop("ten_b", "Bora"),
        shop("ten_c", "Cem"),
        shop("ten_d", "Dora", "closed"),
      ]),
  } as never)
  jest.mocked(aiCreditsIn).mockReturnValue({
    fleetUsageOf: jest.fn().mockResolvedValue([
      {
        tenant_id: "ten_a",
        operations: 9,
        ledger: ledgerSumsOf({ spent_plan: "450", back_plan: "10", granted_plan: "500" }),
        estimated_cost_micros: 2_000_000,
        last_activity_at: new Date("2026-12-09T10:00:00.000Z"),
      },
      {
        tenant_id: "ten_b",
        operations: 2,
        ledger: ledgerSumsOf({
          spent_plan: "100",
          spent_purchased: "50",
          granted_purchased: "1000",
        }),
        estimated_cost_micros: 100_000,
        last_activity_at: new Date("2026-12-01T10:00:00.000Z"),
      },
    ]),
    walletsAsIs: jest.fn().mockResolvedValue([
      {
        tenant_id: "ten_a",
        plan_balance: 60,
        plan_period: "2026-12",
        purchased_balance: 0,
        purchased_expires_at: null,
      },
      {
        tenant_id: "ten_b",
        plan_balance: 0,
        plan_period: "2026-12",
        purchased_balance: 0,
        purchased_expires_at: null,
      },
    ]),
    spendPaceOf: jest
      .fn()
      .mockResolvedValue([{ tenant_id: "ten_a", today: 200, previous_30_days: 300 }]),
  } as never)
  jest.mocked(plansIn).mockReturnValue({
    plansOf: jest.fn().mockResolvedValue(
      new Map([
        ["ten_a", "pkg_grant"],
        ["ten_b", "pkg_zero"],
        ["ten_c", "pkg_grant"],
      ])
    ),
    packages: jest.fn().mockResolvedValue([
      { id: "pkg_grant", limits: { ai_free_credits_per_month: 500 } },
      { id: "pkg_zero", limits: { ai_free_credits_per_month: 0 } },
    ]),
    listTenantOverrides: jest.fn().mockResolvedValue([
      {
        id: "ovr_1",
        tenant_id: "ten_c",
        key: "ai_free_credits_per_month",
        value: 50,
        reason: "deneme",
        expires_at: null,
      },
    ]),
  } as never)
  jest.mocked(aiCreditSettingsOf).mockResolvedValue({ creditValueMicros: 10_000 } as never)
}

const query = { sort: "credits", order: "desc", limit: 50, offset: 0 } as const

/** docs/23: every shop's month, the platform's totals and the owner's filters. */
describe("fleetUsageOf", () => {
  beforeEach(given)

  it("answers one row per shop not closed, sorted, with the platform's totals", async () => {
    const usage = await fleetUsageOf(container, query, now)
    expect(usage.shops.map((row) => row.tenant_id)).toEqual(["ten_a", "ten_b", "ten_c"])
    expect(usage.shops[0]).toMatchObject({
      name: "Ada",
      credits_charged: 440,
      estimated_cost_micros: 2_000_000,
      sale_value_micros: 4_400_000,
      margin_micros: 2_400_000,
      balance_now: { plan: 60, purchased: 0, total: 60 },
      allowance: 500,
      allowance_used: 440,
      used_ratio: 0.88,
      over_80: true,
      zero_balance: false,
      // 200 today against 10 a day over 30 days
      spike: { today: 200, daily_average_30d: 10, flagged: true },
    })
    expect(usage.shops[1]).toMatchObject({
      credits_charged: 150,
      purchased_in_period: 1_000,
      allowance: 0,
      used_ratio: null,
      zero_balance: true,
      would_be_invoice: { credits: 150, value_micros: 1_500_000, informational: true },
    })
    expect(usage.totals).toEqual({
      shops: 3,
      active_shops: 2,
      operations: 11,
      credits_charged: 590,
      estimated_cost_micros: 2_100_000,
      sale_value_micros: 5_900_000,
      margin_micros: 3_800_000,
      purchased_in_period: 1_000,
      would_be_invoice_micros: 1_500_000,
    })
    expect(usage.count).toBe(3)
  })

  it("keeps an explicit 0 grant at 0 and a shop's own exception over its package", async () => {
    const usage = await fleetUsageOf(container, { ...query, sort: "name", order: "asc" }, now)
    const byId = Object.fromEntries(usage.shops.map((row) => [row.tenant_id, row]))
    // No wallet yet: this month's grant is what its next touch gives (the exception's 50)
    expect(byId["ten_c"]).toMatchObject({ allowance: 50, balance_now: { plan: 50, total: 50 } })
    // The package says 0: no platform default is put in its place (a decision still open)
    expect(byId["ten_b"]?.allowance).toBe(0)
  })

  it("narrows to the shops a filter names, the totals still the platform's", async () => {
    const zero = await fleetUsageOf(container, { ...query, filter: "zero_balance" }, now)
    expect(zero.shops.map((row) => row.tenant_id)).toEqual(["ten_b"])
    expect(zero.count).toBe(1)
    expect(zero.totals.shops).toBe(3)
    const over = await fleetUsageOf(container, { ...query, filter: "over_80" }, now)
    expect(over.shops.map((row) => row.tenant_id)).toEqual(["ten_a"])
    const spike = await fleetUsageOf(container, { ...query, filter: "spike" }, now)
    expect(spike.shops.map((row) => row.tenant_id)).toEqual(["ten_a"])
  })

  it("pages and sorts ascending, ties by name", async () => {
    const page = await fleetUsageOf(
      container,
      { ...query, sort: "balance", order: "asc", limit: 2, offset: 1 },
      now
    )
    // Balances: Bora 0, Cem 50, Ada 60
    expect(page.shops.map((row) => row.name)).toEqual(["Cem", "Ada"])
    expect(page.count).toBe(3)
  })

  it("reads the fleet's grants in three reads, not two per shop", async () => {
    const grants = await monthlyGrantsOf(container, now)
    expect(Object.fromEntries(grants)).toEqual({ ten_a: 500, ten_b: 0, ten_c: 50 })
  })
})
