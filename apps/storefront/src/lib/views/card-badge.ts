import type { CardBadgeView, Translate } from "@qticaret/ui"
import type { StoreCardFacts } from "@qticaret/types"
import { localeOf } from "@qticaret/ui/lib/locale"
import { ROUTE_DEFAULT_LOCALE } from "@qticaret/ui/routes"

/**
 * A card's badge from its facts (the owner, 2026-11-24): the product's
 * own line as the shop wrote it, "Çok satan" and "Yeni" in the
 * storefront's words. None without one, or from a backend before it.
 */
export function cardBadge(badge: StoreCardFacts["badge"], t: Translate): CardBadgeView | null {
  if (!badge) {
    return null
  }
  switch (badge.kind) {
    case "manual": {
      // The shop wrote it in Turkish; its language row is not read on cards yet (K22)
      if (localeOf(t) !== ROUTE_DEFAULT_LOCALE) {
        return null
      }
      const text = typeof badge.text === "string" ? badge.text.trim() : ""
      return text ? { text, kind: "manual" } : null
    }
    case "best_seller":
      return { text: t("product.badge_best_seller"), kind: "best_seller" }
    case "new":
      return { text: t("product.badge_new"), kind: "new" }
    default:
      // A kind this build does not know: no badge rather than a wrong one
      return null
  }
}
