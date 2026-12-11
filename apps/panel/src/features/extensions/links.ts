import { linkOptions } from "@tanstack/react-router"
import { CHANNEL_PATHS } from "@/features/marketplaces/channels"
import { settingsLinkOf } from "@/features/settings/integrations"
import { purchasesAllowed } from "@/lib/connection"

/**
 * Where each entry is set up today: the settings screen it lived on before
 * Eklentiler, so nothing is set up twice (the detail's Bağlantı tab and
 * the attention box's actions lead there).
 */
export function screenOf(id: string) {
  switch (id) {
    case "installments":
      return linkOptions({ to: "/settings/payments", search: { part: "installments" } })
    case "payment_links":
      return linkOptions({ to: "/settings/payments", search: { part: "payment-links" } })
    case "international":
      return linkOptions({ to: "/settings/payments", search: { part: "international" } })
    case "bank_transfer":
    case "cash_on_delivery":
      return linkOptions({ to: "/settings/payments/$provider", params: { provider: id } })
    case "birfatura":
    case "parasut":
      return linkOptions({ to: "/settings/einvoice", search: { part: "program" } })
    case "accounting_package":
      return linkOptions({ to: "/settings/einvoice", search: { part: "accounting" } })
    case "trendyol":
      return linkOptions({ to: CHANNEL_PATHS.trendyol })
    case "n11":
      return linkOptions({ to: CHANNEL_PATHS.n11 })
    case "product_feeds":
      return linkOptions({ to: "/settings/marketing", search: { part: "feeds" } })
    case "abandoned_cart":
      return linkOptions({ to: "/settings/marketing", search: { part: "carts" } })
    case "automations":
      return linkOptions({ to: "/settings/marketing", search: { part: "automations" } })
    case "bulk_messages":
      return linkOptions({ to: "/settings/marketing", search: { part: "bulk" } })
    case "popups":
      return linkOptions({ to: "/popups" })
    case "gift_cards":
      return linkOptions({ to: "/promotions/gift-cards" })
    case "smtp":
    case "mailboxes":
      return linkOptions({ to: "/settings/notifications", search: { part: "email" } })
    case "ai_credits":
    case "ai_own_keys":
      return linkOptions({ to: "/settings/ai", search: { part: "services" } })
    case "ai_reviews":
    case "ai_storefront_search":
      return linkOptions({ to: "/settings/ai" })
    case "woocommerce":
    case "shopify":
    case "wordpress":
    case "migration_files":
      return linkOptions({ to: "/settings/migration/new" })
    default:
      return settingsLinkOf(id) ?? linkOptions({ to: "/settings/features" })
  }
}

/** "Paketleri gör" and "Yükselt": the subscription page on the web, support in the store app. */
export const packagesLink = () =>
  purchasesAllowed()
    ? linkOptions({ to: "/settings/subscription" })
    : linkOptions({ to: "/settings/support" })
