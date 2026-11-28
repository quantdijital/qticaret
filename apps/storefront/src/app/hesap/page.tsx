import type { Metadata } from "next"
import { requireCustomer } from "@/lib/account/guard"
import { t } from "@/lib/i18n"
import { robotsOnly } from "@/lib/seo/metadata"
import { accountActions } from "@/lib/theme-actions"
import { accountView, customerOrders, startingCategories } from "@/lib/views/account"
import { theme } from "@/theme"
import { pathTo } from "@qticaret/ui/routes"

export const metadata: Metadata = robotsOnly("noindex,nofollow", t("account.title"))

/**
 * `/hesap` (D8): the signed-in customer's latest orders; with none yet,
 * the shop's categories to start from.
 */
export default async function AccountHome({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [customer, query] = await Promise.all([requireCustomer(pathTo("account")), searchParams])
  const { orders } = await customerOrders(0, 3, t)
  const categories = orders.length === 0 ? await startingCategories() : []
  return (
    <theme.AccountPage
      t={t}
      actions={accountActions}
      view={accountView("overview", customer, t, {
        orders,
        categories,
        notice: query["hosgeldin"] === "1" ? t("account.notice_welcome") : null,
      })}
    />
  )
}
