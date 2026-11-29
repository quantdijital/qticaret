import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { giftCardsOn } from "@/lib/cart/gift"
import { requestT } from "@/lib/i18n/request"
import { robotsOnly } from "@/lib/seo/metadata"
import { giftCardActions } from "@/lib/theme-actions"
import { theme } from "@/theme"
import { routeTo } from "@qticaret/ui/routes"
import { localeOf } from "@qticaret/ui/lib/locale"

// A form for one shopper's code: nothing to index
export async function generateMetadata(): Promise<Metadata> {
  const t = await requestT()
  return robotsOnly("noindex,nofollow", t("gift.balance_title"))
}

/**
 * `/hediye-karti/bakiye` (adr/0025 Ek 2026-11-03): a gift card's balance
 * by its code, sent in a form's body. Not there while the shop sells no
 * gift cards (the backend's route answers 404 then too).
 */
export default async function GiftCardBalancePage() {
  const t = await requestT()
  if (!(await giftCardsOn())) {
    notFound()
  }
  return (
    <theme.GiftCardBalancePage
      t={t}
      actions={giftCardActions}
      view={{
        title: t("gift.balance_title"),
        text: t("gift.balance_text"),
        breadcrumbs: [
          { label: t("home.label"), path: routeTo("home", localeOf(t)) },
          { label: t("gift.balance_title"), path: null },
        ],
      }}
    />
  )
}
