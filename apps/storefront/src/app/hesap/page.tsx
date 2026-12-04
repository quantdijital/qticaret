import type { Metadata } from "next"
import { requireCustomer } from "@/lib/account/guard"
import { CLAIM_NOTICE } from "@/lib/account/invite"
import { requestT } from "@/lib/i18n/request"
import { robotsOnly } from "@/lib/seo/metadata"
import { accountActions } from "@/lib/theme-actions"
import { accountView, customerOrders, startingCategories } from "@/lib/views/account"
import { theme } from "@/theme"
import { routeTo } from "@qticaret/ui/routes"
import { localeOf } from "@qticaret/ui/lib/locale"

export async function generateMetadata(): Promise<Metadata> {
  const t = await requestT()
  return robotsOnly("noindex,nofollow", t("account.title"))
}

/**
 * `/hesap` (D8): the signed-in customer's latest orders; with none yet,
 * the shop's categories to start from. `?davet=` says how a migration
 * invite's claim went (`tasindi`, `olmadi`).
 */
export default async function AccountHome({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const t = await requestT()
  const [customer, query] = await Promise.all([
    requireCustomer(routeTo("account", localeOf(t))),
    searchParams,
  ])
  const { orders } = await customerOrders(0, 3, t)
  const categories = orders.length === 0 ? await startingCategories() : []
  return (
    <theme.AccountPage
      t={t}
      actions={accountActions}
      view={accountView("overview", customer, t, {
        orders,
        categories,
        notice:
          query["hosgeldin"] === "1"
            ? t("account.notice_welcome")
            : query["davet"] === CLAIM_NOTICE.taken
              ? t("account.notice_invite_claimed")
              : query["davet"] === CLAIM_NOTICE.failed
                ? t("account.notice_invite_failed")
                : null,
      })}
    />
  )
}
