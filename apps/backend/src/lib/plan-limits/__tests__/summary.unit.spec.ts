import { LIMIT_KEYS, PLATFORM_FLAGS, isGrantLimit } from "@qticaret/types/control-plane"
import { RESTRICTED_UNTRUSTED } from "../../../modules/control-plane/trusted-state"
import { DEFAULT_PLAN_STATE, NO_LIMITS } from "../../../modules/control-plane/types"
import { readPlanSummary } from "../summary"
import { USAGE_CACHE_MS, forgetUsage } from "../usage"

const MB = 1024 * 1024

function shop(managed: boolean) {
  const counts = { products: 41 }
  const state = {
    ...DEFAULT_PLAN_STATE(managed),
    // A verified document has a serial; managed without one there is none to trust
    serial: managed ? 7 : null,
    package_code: managed ? "standart" : null,
    shop_no: managed ? "482913" : null,
    limits: { ...NO_LIMITS, products: 50, orders_per_month: 10, staff: 3, storage_mb: 100 },
    billing: managed
      ? {
          status: "active" as const,
          due_on: null,
          grace_ends_on: null,
          amount: null,
          currency: "TRY" as const,
        }
      : null,
  }
  const services: Record<string, unknown> = {
    control_plane: { planState: () => Promise.resolve(state) },
    product: { listAndCountProducts: () => Promise.resolve([[], counts.products]) },
    user: {
      listAndCountUsers: () => Promise.resolve([[], 2]),
      listAndCountInvites: () => Promise.resolve([[], 1]),
    },
    media: { storedBytes: () => Promise.resolve(80 * MB + 1) },
    content_drafts: { usedIn: () => Promise.resolve(4) },
    query: { graph: () => Promise.resolve({ data: [], metadata: { count: 12 } }) },
  }
  return { container: { resolve: (key: string) => services[key] } as never, counts }
}

beforeEach(() => {
  forgetUsage()
})

describe("readPlanSummary (Settings > Abonelik, adr/0061 Ek C14)", () => {
  it("gives each limit its kind, use and allowance; seats count open invitations", async () => {
    const now = new Date("2026-11-15T09:00:00.000Z")
    const summary = await readPlanSummary(shop(true).container, now)

    expect(summary).toMatchObject({
      managed: true,
      status: "active",
      package_code: "standart",
      period: "2026-11",
      warning_ratio: 0.8,
      payment_instruction: null,
      billing: { status: "active", amount: null },
      // The support number Settings shows, read signed in (adr/0091 addendum §6)
      shop_no: "482913",
    })
    expect(summary.limits).toEqual([
      { key: "products", kind: "block", unit: "count", monthly: false, used: 41, max: 50 },
      { key: "orders_per_month", kind: "warn", unit: "count", monthly: true, used: 12, max: 10 },
      { key: "staff", kind: "block", unit: "count", monthly: false, used: 3, max: 3, pending: 1 },
      { key: "storage_mb", kind: "block", unit: "mb", monthly: false, used: 81, max: 100 },
      {
        key: "llm_credits_per_month",
        kind: "block",
        unit: "count",
        monthly: true,
        used: 4,
        max: null,
      },
      {
        key: "custom_domains",
        kind: "later",
        unit: "count",
        monthly: false,
        used: null,
        max: null,
      },
      // A document without the grant gives none (adr/0085 K5)
      {
        key: "ai_free_credits_per_month",
        kind: "grant",
        unit: "count",
        monthly: true,
        used: null,
        max: 0,
      },
      // The marketing e-mail credits' allowance, the same way (docs/27 M2)
      {
        key: "email_marketing_monthly",
        kind: "grant",
        unit: "count",
        monthly: true,
        used: null,
        max: 0,
      },
      // The mailboxes the package includes (docs/27 M7), the same way
      {
        key: "mailboxes_included",
        kind: "grant",
        unit: "count",
        monthly: false,
        used: null,
        max: 0,
      },
    ])
  })

  it("shows the monthly AI credit grant as the document gives it, counting nothing", async () => {
    const { container } = shop(true)
    const services = container as unknown as { resolve: (key: string) => unknown }
    const state = await (
      services.resolve("control_plane") as { planState: () => Promise<{ limits: object }> }
    ).planState()
    state.limits = { ...state.limits, ai_free_credits_per_month: 300 }

    const summary = await readPlanSummary(container)

    expect(summary.limits.find((limit) => limit.key === "ai_free_credits_per_month")).toEqual({
      key: "ai_free_credits_per_month",
      kind: "grant",
      unit: "count",
      monthly: true,
      used: null,
      max: 300,
    })
  })

  it("lifts the package's name and the payment instruction out of the signed billing (Ek C16)", async () => {
    const { container } = shop(true)
    const services = container as unknown as { resolve: (key: string) => unknown }
    const state = await (
      services.resolve("control_plane") as { planState: () => Promise<Record<string, unknown>> }
    ).planState()
    state["billing"] = {
      status: "past_due",
      due_on: "2026-12-01",
      grace_ends_on: "2026-12-08",
      amount: 149_000,
      currency: "TRY",
      package_name: "Profesyonel Ağ",
      payment_instruction: "IBAN: TR12",
    }

    const summary = await readPlanSummary(container)

    expect(summary).toMatchObject({
      package_name: "Profesyonel Ağ",
      payment_instruction: "IBAN: TR12",
    })
    // A document without the terms (an older control plane): each one null
    expect(summary.billing).toEqual({
      status: "past_due",
      due_on: "2026-12-01",
      grace_ends_on: "2026-12-08",
      amount: 149_000,
      currency: "TRY",
      period: null,
      price: null,
      trial_started_on: null,
      trial_ends_on: null,
    })
  })

  it("passes the subscription's terms through: period, price and trial (Ek C20)", async () => {
    const { container } = shop(true)
    const services = container as unknown as { resolve: (key: string) => unknown }
    const state = await (
      services.resolve("control_plane") as { planState: () => Promise<Record<string, unknown>> }
    ).planState()
    state["billing"] = {
      status: "trialing",
      due_on: "2026-11-15",
      grace_ends_on: null,
      amount: 149_000,
      currency: "TRY",
      period: "yearly",
      price: 1_490_000,
      trial_started_on: "2026-11-01",
      trial_ends_on: "2026-11-15",
    }

    const summary = await readPlanSummary(container)

    expect(summary.billing).toMatchObject({
      status: "trialing",
      period: "yearly",
      price: 1_490_000,
      trial_started_on: "2026-11-01",
      trial_ends_on: "2026-11-15",
    })
    // The month the limits count stays the summary's own
    expect(summary.period).toMatch(/^\d{4}-\d{2}$/)
  })

  it("lists the package's features as the signed flags set them, test-only ones left out", async () => {
    const { container } = shop(true)
    const services = container as unknown as { resolve: (key: string) => unknown }
    const state = await (
      services.resolve("control_plane") as { planState: () => Promise<Record<string, unknown>> }
    ).planState()
    state["platform_flags"] = { "catalog.product_videos": false, "test.platform_sample": false }

    const summary = await readPlanSummary(container)

    // A flag the document does not name takes its default (on)
    expect(summary.features).toEqual([
      { key: "catalog.product_videos", enabled: false },
      { key: "ai.own_keys", enabled: false },
      // adr/0085 Ek 2026-12-03: own keys a privilege, the platform's credits the default
      { key: "ai.platform_credits", enabled: true },
      // docs/24 D1: off until the platform admin says so
      { key: "sales.international_ready", enabled: false },
      { key: "exchange_rates.accept_rate_jump", enabled: false },
      // adr/0092: off by default
      { key: "marketplaces.trendyol", enabled: false },
      { key: "marketplaces.n11", enabled: false }, // gitleaks:allow (a flag name)
    ])
  })

  it("lists no features from a stored document it does not trust", async () => {
    const { container } = shop(true)
    const services = container as unknown as { resolve: (key: string) => unknown }
    const state = await (
      services.resolve("control_plane") as { planState: () => Promise<Record<string, unknown>> }
    ).planState()
    // A row that failed its checks: managed, no package, no flags; each flag's
    // default ("on") may not be what the last applied document set
    Object.assign(state, RESTRICTED_UNTRUSTED("suspended"))

    const summary = await readPlanSummary(container)

    expect(summary).toMatchObject({ managed: true, status: "suspended", features: [] })
  })

  it("lists no features before the first document arrives", async () => {
    const { container } = shop(true)
    const services = container as unknown as { resolve: (key: string) => unknown }
    const state = await (
      services.resolve("control_plane") as { planState: () => Promise<Record<string, unknown>> }
    ).planState()
    state["serial"] = null

    expect((await readPlanSummary(container)).features).toEqual([])
  })

  it("gives every feature its default without a control plane", async () => {
    const summary = await readPlanSummary(shop(false).container)
    expect(summary.features).toEqual(
      PLATFORM_FLAGS.filter((flag) => flag.testOnly !== true).map((flag) => ({
        key: flag.key,
        enabled: flag.default,
      }))
    )
    expect(summary.features.map((feature) => feature.key)).not.toContain("test.platform_sample")
  })

  it("has no limits and no billing without a control plane", async () => {
    const summary = await readPlanSummary(shop(false).container)
    expect(summary.managed).toBe(false)
    expect(summary.billing).toBeNull()
    expect(summary).toMatchObject({ package_name: null, payment_instruction: null, shop_no: null })
    // No limit, and no grant: free credits come only from a package
    expect(summary.limits.map((limit) => limit.max)).toEqual(
      LIMIT_KEYS.map((key) => (isGrantLimit(key) ? 0 : null))
    )
  })

  it("keeps a count for a few seconds, then counts again", async () => {
    const { container, counts } = shop(true)
    const now = new Date("2026-11-15T09:00:00.000Z")
    const first = await readPlanSummary(container, now)
    counts.products = 45
    const soon = await readPlanSummary(container, new Date(now.getTime() + 1000))
    const later = await readPlanSummary(container, new Date(now.getTime() + USAGE_CACHE_MS))

    expect(first.limits[0]?.used).toBe(41)
    expect(soon.limits[0]?.used).toBe(41)
    expect(later.limits[0]?.used).toBe(45)
  })
})
