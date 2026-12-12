import type { FeatureState } from "@/features/settings/api/features"
import type { IntegrationView } from "@/features/settings/api/integrations"

/**
 * The API's answers for one shop as the Eklentiler page reads them, for
 * the page's tests (and the screenshots' stand-in backend): PayTR and Aras
 * connected, PTT running low on barcodes, Trendyol on without its account,
 * n11 outside the package.
 */
const flag = (key: string, enabled: boolean): FeatureState => ({
  key,
  default: false,
  owner: "tenant",
  enabled,
})

export const FIXTURE_FEATURES: FeatureState[] = [
  flag("payments.cash_on_delivery", false),
  flag("orders.payment_links", true),
  flag("catalog.collections", true),
  flag("catalog.non_physical", false),
  flag("catalog.booking", false),
  flag("ai.reviews", true),
  flag("ai.storefront_search", false),
  { key: "marketplaces.trendyol", default: false, owner: "package", granted: true, enabled: true },
  { key: "marketplaces.n11", default: false, owner: "package", granted: false, enabled: false },
  { key: "sales.international_ready", default: false, owner: "platform", enabled: false },
]

const row = (
  id: string,
  group: IntegrationView["group"],
  state: IntegrationView["state"],
  test: IntegrationView["test"] = state === "connected" ? "account" : null
): IntegrationView => ({ id, group, state, notes: [], test, failures: [] })

export const FIXTURE_OVERVIEW: IntegrationView[] = [
  row("paytr", "payments", "connected"),
  row("iyzico", "payments", "not_set_up"),
  row("aras", "shipping", "connected"),
  row("ptt", "shipping", "connected"),
  row("surat", "shipping", "not_set_up"),
  row("netgsm", "messaging", "not_set_up"),
  row("meta", "marketing", "not_set_up"),
  row("ga4", "marketing", "not_set_up"),
]

const account = (provider: string, settings: Record<string, unknown> | null = null) => ({
  provider,
  state: "connected",
  settings,
  secrets: {},
  secrets_version: 1,
  verified_at: "2026-12-11T11:20:00.000Z",
  updated_at: "2026-12-02T06:12:00.000Z",
})

/** Every endpoint the page reads, by path. */
export const FIXTURE_ANSWERS: Record<string, unknown> = {
  "/admin/features": { features: FIXTURE_FEATURES },
  "/admin/integrations/overview": { integrations: FIXTURE_OVERVIEW },
  "/admin/integrations/credentials": {
    key_configured: true,
    accounts: [
      account("paytr", { merchant_id: "418207", test_mode: false }),
      account("aras", { customer_code: "2210457", test_mode: false, service_url: "" }),
      account("ptt", { customer_id: "903114", test_mode: false }),
    ],
  },
  "/admin/shipping-setup/carriers": { carriers: ["aras", "yurtici", "surat", "ptt"] },
  "/admin/shipping-setup/ptt-barcodes": { ranges: [], remaining: 40, total: 1000, low: true },
  "/admin/platform-settings/payments": {
    section: "payments",
    version: 3,
    values: { installments_enabled: true, max_installment: 9, card_provider: "paytr" },
  },
  "/admin/platform-settings/bank_transfer": {
    section: "bank_transfer",
    version: 2,
    values: {
      enabled: true,
      account_holder: "Atölye Bıçak Ltd.",
      bank_name: "Ziraat Bankası",
      iban: "TR330006100519786457841326",
      deadline_hours: 24,
    },
  },
  "/admin/platform-settings/international": {
    section: "international",
    version: 1,
    values: {
      international_sales: false,
      currency: "usd",
      countries: null,
      card_provider: "paytr",
      rate_type: "forex_selling",
      margin_percent: 0,
      rounding: "ninety_nine",
      etgb_limit_warning: true,
    },
  },
  "/admin/platform-settings/invoicing": {
    section: "invoicing",
    version: 1,
    values: { provider: "birfatura", trigger: "shipped", carriers: {}, series: null },
  },
  "/admin/marketing-automations": {
    automations: [
      { key: "welcome", template: "w", enabled: true, switch: "automations", sent_30d: 64 },
      { key: "cart_reminder", template: "c", enabled: true, switch: "marketing", sent_30d: 118 },
      { key: "review_request", template: "r", enabled: true, switch: "automations", sent_30d: 41 },
      { key: "winback", template: "b", enabled: false, switch: "automations", sent_30d: 0 },
      { key: "price_drop", template: "p", enabled: false, switch: "automations", sent_30d: 0 },
    ],
  },
  "/admin/marketing-feeds": {
    feeds: {
      enabled: true,
      storefront_set: true,
      targets: ["google", "meta", "cimri", "akakce"].map((target) => ({
        target,
        url: `https://atolyebicak.com/feeds/${target}.xml`,
        item_count: 312,
        generated_at: "2026-12-12T08:00:00.000Z",
      })),
    },
  },
  "/admin/google": {
    google: {
      configured: true,
      connected: false,
      email: null,
      merchant_id: null,
      search_console: { granted: false, site: null },
      last_sync: null,
    },
  },
  "/admin/einvoice/birfatura": {
    birfatura: {
      token: { state: "ok", made_at: "2026-11-20T09:00:00.000Z" },
      last_pull: { at: "2026-12-12T10:05:00.000Z", orders: 6 },
    },
  },
  "/admin/einvoice/parasut": {
    parasut: { available: false, authorize_url: null, connection: null },
  },
  "/admin/plan": {
    plan: {
      package_code: "buyume",
      package_name: "Büyüme",
      managed: true,
      limits: [],
      features: [],
    },
  },
}
