import type { Capability } from "@/features/auth/api/staff"

/**
 * Eklentiler (extensions): every optional capability of the shop in one
 * place, each mapped to the API that already turns it on (the inventory of
 * 2026-12-11). Nothing here stores state: a capability's state is read
 * from the screens' own queries (`use-extensions.ts`) and judged by
 * `state.ts`. Its words are `extensions.items.<id>.*`.
 */

export const EXTENSION_CATEGORIES = [
  "payments",
  "shipping",
  "invoicing",
  "marketplaces",
  "marketing",
  "messaging",
  "ai",
  "catalog",
  "migration",
] as const
export type ExtensionCategory = (typeof EXTENSION_CATEGORIES)[number]

/**
 * The row's control: `switch` turns it on and off in one call; `connect`
 * needs an account first (connected services have no pause today, adr
 * pending); `open` is a tool with no switch of its own.
 */
export type ExtensionKind = "switch" | "connect" | "open"

/** What the switch calls, when the kind is `switch`. */
export type ExtensionToggle =
  | { type: "flag"; key: string }
  /** `payments.installments_enabled` (Ayarlar > Ödeme > Taksit). */
  | { type: "installments" }
  /** `bank_transfer.enabled`, once the account is written. */
  | { type: "bank_transfer" }
  /** The feeds' address: issued (on) or revoked (off). */
  | { type: "feeds" }
  /** A ready-made automation's own switch (`useToggleAutomation`). */
  | { type: "automation"; key: string }

/** The brand's own file (`public/marks/`, README there) or its initials on a plain tile. */
export type ExtensionMark = { file: string } | { mono: string }

export interface ExtensionEntry {
  id: string
  category: ExtensionCategory
  kind: ExtensionKind
  toggle?: ExtensionToggle
  /** The flag that grants or turns it on (a package flag gates the whole entry). */
  flag?: string
  /** The provider account behind it (`/admin/integrations/credentials/:provider`). */
  credential?: string
  mark?: ExtensionMark
  /** A capability besides `settings`, which the whole page needs. */
  needs?: Capability
  /** Its audit-log records (`resource_type` and `resource_id`), for the detail's last changes. */
  audit?: { type: string; id: string }
}

const flag = (
  id: string,
  category: ExtensionCategory,
  key: string,
  extra: Partial<ExtensionEntry> = {}
): ExtensionEntry => ({
  id,
  category,
  kind: "switch",
  toggle: { type: "flag", key },
  flag: key,
  audit: { type: "feature", id: key },
  ...extra,
})

const account = (
  id: string,
  category: ExtensionCategory,
  mark: ExtensionMark,
  extra: Partial<ExtensionEntry> = {}
): ExtensionEntry => ({
  id,
  category,
  kind: "connect",
  credential: id,
  mark,
  audit: { type: "integration_credentials", id },
  ...extra,
})

const settingsAudit = (section: string) => ({ type: "platform_settings", id: section })

export const EXTENSIONS: readonly ExtensionEntry[] = [
  // Ödeme
  account("paytr", "payments", { file: "paytr.png" }),
  account("iyzico", "payments", { file: "iyzico.svg" }),
  {
    id: "installments",
    category: "payments",
    kind: "switch",
    toggle: { type: "installments" },
    audit: settingsAudit("payments"),
  },
  {
    id: "bank_transfer",
    category: "payments",
    kind: "switch",
    toggle: { type: "bank_transfer" },
    audit: settingsAudit("bank_transfer"),
  },
  flag("cash_on_delivery", "payments", "payments.cash_on_delivery"),
  flag("payment_links", "payments", "orders.payment_links"),
  {
    id: "international",
    category: "payments",
    kind: "open",
    audit: settingsAudit("international"),
  },
  // Kargo
  account("aras", "shipping", { file: "aras.svg" }),
  account("yurtici", "shipping", { file: "yurtici.svg" }),
  account("ptt", "shipping", { file: "ptt.png" }),
  account("surat", "shipping", { file: "surat.png" }),
  account("dhlecommerce", "shipping", { mono: "DHL" }),
  // Fatura
  {
    id: "birfatura",
    category: "invoicing",
    kind: "connect",
    mark: { mono: "BF" },
    audit: settingsAudit("invoicing"),
  },
  { id: "parasut", category: "invoicing", kind: "connect", mark: { mono: "P" } },
  { id: "accounting_package", category: "invoicing", kind: "open" },
  // Pazaryeri: the package grants the flag, the shop switches it and connects its account
  flag("trendyol", "marketplaces", "marketplaces.trendyol", {
    credential: "trendyol",
    mark: { mono: "T" },
  }),
  flag("n11", "marketplaces", "marketplaces.n11", { credential: "n11", mark: { mono: "n11" } }),
  // Pazarlama
  { id: "google", category: "marketing", kind: "connect", mark: { mono: "G" } },
  account("meta", "marketing", { mono: "M" }),
  account("ga4", "marketing", { mono: "GA4" }),
  { id: "product_feeds", category: "marketing", kind: "switch", toggle: { type: "feeds" } },
  {
    id: "abandoned_cart",
    category: "marketing",
    kind: "switch",
    toggle: { type: "automation", key: "cart_reminder" },
    audit: settingsAudit("marketing"),
  },
  { id: "automations", category: "marketing", kind: "open", audit: settingsAudit("automations") },
  flag("bulk_messages", "marketing", "marketing.campaigns"),
  flag("popups", "marketing", "marketing.popups"),
  flag("gift_cards", "marketing", "promotions.gift_cards"),
  flag("indexnow", "marketing", "seo.indexnow"),
  // İletişim
  account("netgsm", "messaging", { mono: "N" }),
  account("smtp", "messaging", { mono: "@" }),
  { id: "mailboxes", category: "messaging", kind: "open" },
  // Yapay zekâ: the owner's alone to switch (OWNER_ONLY_FLAGS)
  flag("ai_credits", "ai", "ai.platform_credits"),
  flag("ai_reviews", "ai", "ai.reviews"),
  flag("ai_assistant", "ai", "ai.assistant"),
  flag("ai_storefront_search", "ai", "ai.storefront_search"),
  flag("ai_own_keys", "ai", "ai.own_keys"),
  // The writing guidance, scenes and how often suggestions are used (Ayarlar > Yapay zekâ's until 2026-12-12)
  { id: "ai_writing", category: "ai", kind: "open" },
  // Katalog
  flag("restricted", "catalog", "catalog.restricted"),
  flag("age_verification", "catalog", "compliance.age_verification"),
  flag("addons", "catalog", "catalog.addons"),
  flag("collections", "catalog", "catalog.collections"),
  flag("product_videos", "catalog", "catalog.product_videos"),
  flag("publish_gate", "catalog", "seo.publish_gate"),
  flag("preorder", "catalog", "stock.preorder"),
  flag("non_physical", "catalog", "catalog.non_physical"),
  flag("booking", "catalog", "catalog.booking"),
  flag("wholesale", "catalog", "customers.wholesale"),
  flag("marketing_sections", "catalog", "storefront.marketing_sections"),
  // Taşıma: the owner's (`migration`)
  account("woocommerce", "migration", { mono: "W" }, { kind: "open", needs: "migration" }),
  account("shopify", "migration", { mono: "S" }, { kind: "open", needs: "migration" }),
  { id: "wordpress", category: "migration", kind: "open", needs: "migration" },
  { id: "migration_files", category: "migration", kind: "open", needs: "migration" },
]

/** An entry by id; an unknown id is a mistake in code. */
export function extensionById(id: string): ExtensionEntry {
  const entry = EXTENSIONS.find((each) => each.id === id)
  if (!entry) {
    throw new Error(`no extension "${id}"`)
  }
  return entry
}

/** The detail's related switches: other entries that belong with this one. */
export const RELATED: Readonly<Record<string, readonly string[]>> = {
  paytr: ["installments"],
  iyzico: ["installments"],
  installments: ["paytr", "iyzico"],
  product_feeds: ["google"],
  google: ["product_feeds"],
  abandoned_cart: ["automations"],
  restricted: ["age_verification"],
  age_verification: ["restricted"],
  non_physical: ["booking"],
  booking: ["non_physical"],
  ai_storefront_search: ["ai_own_keys"],
  ai_own_keys: ["ai_storefront_search"],
}
