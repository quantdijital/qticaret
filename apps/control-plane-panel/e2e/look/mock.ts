import type { Page, Route } from "@playwright/test"
import { TARGET, iso } from "./fleet"
import type { Shop } from "./fleet"
import { operationsOf, provisioningOf } from "./runs"
import { dashboardOf, fleetOf, listOf, overviewOf } from "./scenarios"
import type { Scenario } from "./scenarios"
import { activityOf, shopSummaryOf, subscriptionOf, supportRowsOf, usageHealthOf } from "./shop"

/**
 * Serves the control plane's answers from the look harness's fixtures
 * (`page.route`): a signed-in owner past 2FA and the scenario's fleet. Any
 * call it does not know answers 404 `cp.not_found`, so a screen that asks
 * for something new shows its own error state instead of hanging.
 */

const ME = {
  id: "user_owner",
  email: "deniz@quantdijital.com",
  first_name: "Deniz",
  last_name: "Kaya",
  role: "owner",
  pending: false,
  enrol_by: null,
  enrolment_token_required: false,
  mfa: { required: true, enabled: true, passed: true },
}

const PLAN = (id: string, code: string, name: string, price: number) => ({
  id,
  code,
  name,
  price,
  currency_code: "TRY",
  period: "monthly",
  trial_days: 14,
  grace_days: 7,
  archived_at: null,
  created_at: iso(-90 * 86_400_000),
  features: {},
  tenant_count: 12,
  limits: {
    products: 5000,
    orders_per_month: 10000,
    staff: 10,
    storage_mb: 20480,
    llm_credits_per_month: 2000,
    ai_free_credits_per_month: 300,
    email_marketing_monthly: 5000,
    mailboxes_included: 3,
    custom_domains: 3,
  },
})
const PLANS = [
  PLAN("pkg_start", "baslangic", "Başlangıç", 49_000),
  PLAN("pkg_pro", "profesyonel", "Profesyonel", 149_000),
  PLAN("pkg_plus", "kurumsal", "Kurumsal", 399_000),
]

function detailOf(shop: Shop) {
  return {
    tenant: {
      id: shop.id,
      slug: shop.slug,
      shop_no: shop.shop_no,
      name: shop.name,
      status: shop.status,
      status_changed_at: shop.status_changed_at,
      sector_pack: "bicak",
      sector_pack_version: 4,
      sector_pack_applied_at: shop.created_at,
      preset: null,
      preset_version: null,
      preset_applied_at: null,
      created_at: shop.created_at,
      created_by: "Deniz Kaya",
      next_payment_on: shop.next_payment_on,
    },
    company: {
      id: "tenco_1",
      kind: "company",
      legal_name: `${shop.name} Ticaret Ltd. Şti.`,
      tax_office: "Kadıköy",
      tax_number: "4810293847",
      tckn_masked: null,
      address_line: "Caferağa Mah. Moda Cad. No: 41/2",
      district: "Kadıköy",
      city: "İstanbul",
      postal_code: "34710",
      country_code: "TR",
    },
    contacts: [
      {
        id: "tenct_1",
        name: "Emre Şahin",
        role: "owner",
        email: `emre@${shop.slug}.com`,
        phone: "+905051937420",
        is_primary_billing: true,
        created_at: shop.created_at,
      },
    ],
    domains: shop.primary_hostname
      ? [
          {
            id: "tendm_1",
            hostname: shop.primary_hostname,
            kind: "platform_subdomain",
            verification: "verified",
            is_primary: true,
            created_at: shop.created_at,
          },
        ]
      : [],
    notes: [],
    package: PLANS.find((plan) => plan.id === shop.package?.id) ?? null,
    overrides: [],
    limits: (() => {
      const plan = PLANS.find((each) => each.id === shop.package?.id)
      if (!plan) return []
      const keys = [
        "products",
        "orders_per_month",
        "staff",
        "storage_mb",
        "llm_credits_per_month",
        "custom_domains",
      ] as const
      return keys.map((key) => ({ key, package: plan.limits[key], value: plan.limits[key] }))
    })(),
    platform_flags: [],
    features: [],
    feature_overrides: [],
    version: {
      reported: shop.version.reported
        ? { ...shop.version.reported, reported_at: iso(-40 * 60_000) }
        : null,
      target: shop.version.target
        ? {
            id: "rel_160",
            ...TARGET,
            set_at: iso(-5 * 86_400_000),
            set_by: "Deniz Kaya",
            reason: "Kasım sürümü",
          }
        : null,
      matches: shop.version.reported && shop.version.target ? !shop.version.drift : null,
    },
    backup: shop.backup,
    closure: {
      closed_at: shop.status === "closed" ? shop.status_changed_at : null,
      retain_until: shop.status === "closed" ? iso(60 * 86_400_000) : null,
      purged_at: null,
      removable: shop.status === "provisioning",
    },
  }
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })

export interface MockOptions {
  /** The signed-in member's role (default `owner`). */
  role?: "owner" | "operator" | "finance" | "readonly" | undefined
}

export async function mockControlPlane(
  page: Page,
  scenario: Scenario,
  options: MockOptions = {}
): Promise<void> {
  const fleet = fleetOf(scenario)
  const busy = scenario === "busy"
  const me = { ...ME, role: options.role ?? ME.role }
  const byId = (id: string) => fleet.find((shop) => shop.id === id)
  // The API's paths only: the dev server's own modules (`/src/features/auth/…`) pass
  const isApi = (url: URL) =>
    url.pathname.startsWith("/admin/cp/") || url.pathname.startsWith("/auth/")
  await page.route(isApi, async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname
    const method = route.request().method()
    if (path === "/admin/cp/me") return json(route, { me })
    if (path === "/admin/cp/dashboard") return json(route, dashboardOf(fleet))
    if (path === "/admin/cp/fleet-overview") return json(route, overviewOf(fleet))
    if (path === "/admin/cp/operations")
      return json(route, operationsOf(fleet, scenario !== "busy"))
    if (path === "/admin/cp/support-requests" && method === "GET") {
      const tenantId = url.searchParams.get("tenant_id")
      const state = url.searchParams.get("state") ?? "open"
      const rows = supportRowsOf(fleet, busy)
        .filter((row) => !tenantId || row.tenant.id === tenantId)
        .filter(
          (row) =>
            state === "all" ||
            (state === "waiting_staff"
              ? row.state === state
              : state === "open"
                ? row.state !== "closed"
                : row.state === state)
        )
      return json(route, { requests: rows, count: rows.length, offset: 0, limit: 50 })
    }
    if (path === "/admin/cp/support-requests/summary") {
      return json(
        route,
        scenario === "busy"
          ? { unread: 3, waiting: 5, open: 9, oldest_waiting_at: iso(-31 * 3_600_000) }
          : { unread: 0, waiting: 0, open: 0, oldest_waiting_at: null }
      )
    }
    if (path === "/admin/cp/plans") return json(route, { plans: PLANS, platform_flags: [] })
    if (path === "/admin/cp/sector-packs") {
      return json(route, {
        sector_packs: [
          {
            code: "bicak",
            version: 4,
            name: "Bıçak ve kesici aletler",
            description: "Bıçak, çakı ve bileme ürünleri için özellik şablonları ve kategoriler.",
            counts: {
              attribute_templates: 6,
              attributes: 31,
              categories: 18,
              flags: 2,
              seo_templates: 4,
              presets: 0,
            },
            presets: [],
            sample_products: 24,
          },
        ],
      })
    }
    if (path === "/admin/cp/tenant-availability")
      return json(route, { slug: { available: true }, domain: "quantticaret.com" })
    if (path === "/admin/cp/tenants" && method === "GET")
      return json(route, listOf(fleet, url.searchParams))
    const tenant = /^\/admin\/cp\/tenants\/([^/]+)(\/.*)?$/.exec(path)
    const shop = tenant ? byId(decodeURIComponent(tenant[1] ?? "")) : undefined
    if (tenant && shop) {
      const rest = tenant[2] ?? ""
      if (rest === "") return json(route, detailOf(shop))
      const runsReader = me.role === "owner" || me.role === "operator"
      if (rest.startsWith("/provisioning") && !runsReader)
        return json(route, { type: "not_allowed", message: "cp.forbidden" }, 403)
      if (rest === "/provisioning") return json(route, provisioningOf(shop))
      const run = /^\/provisioning\/runs\/(.+)$/.exec(rest)
      if (run) {
        const state = provisioningOf(shop)
        const full =
          state.latest?.id === run[1]
            ? state.latest
            : { ...state.runs.find((each) => each.id === run[1]), steps: [] }
        return json(route, { run: full })
      }
      if (rest === "/activity") return json(route, activityOf(shop))
      if (rest === "/usage-health") return json(route, usageHealthOf(shop))
      if (rest === "/subscription") return json(route, subscriptionOf(shop))
      if (rest === "/summary") return json(route, shopSummaryOf(shop, busy))
    }
    return json(route, { type: "not_found", message: "cp.not_found" }, 404)
  })
}
