import { linkOptions } from "@tanstack/react-router"
import { CHANNEL_PATHS } from "@/features/marketplaces/channels"
import { purchasesAllowed } from "@/lib/connection"

/** An entry's page tabs: Genel, Kurulum (its own form), Etkinlik (changes and errors). */
export const EXTENSION_TABS = ["general", "setup", "activity"] as const
export type ExtensionTab = (typeof EXTENSION_TABS)[number]

/** An entry's own page, on a tab ("Bağla" opens Kurulum). */
export const extensionLink = (id: string, tab?: ExtensionTab) =>
  linkOptions({
    to: "/extensions/$id",
    params: { id },
    search: tab && tab !== "general" ? { part: tab } : {},
  })

/**
 * Where a tool's work is done, for the entries that have a screen of their
 * own rather than a form (a marketplace's channel, pop-ups, gift cards,
 * moving the shop in); none for the rest, which are set up on their page.
 */
export function toolScreenOf(id: string) {
  switch (id) {
    case "trendyol":
      return linkOptions({ to: CHANNEL_PATHS.trendyol })
    case "n11":
      return linkOptions({ to: CHANNEL_PATHS.n11 })
    case "popups":
      return linkOptions({ to: "/popups" })
    case "gift_cards":
      return linkOptions({ to: "/promotions/gift-cards" })
    case "woocommerce":
    case "shopify":
    case "wordpress":
    case "migration_files":
      return linkOptions({ to: "/settings/migration/new" })
    default:
      return null
  }
}

/** "Paketleri gör" and "Yükselt": the subscription page on the web, support in the store app. */
export const packagesLink = () =>
  purchasesAllowed()
    ? linkOptions({ to: "/settings/subscription" })
    : linkOptions({ to: "/settings/support" })
