import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCustomer } from "@/lib/account/guard"
import { requestT } from "@/lib/i18n/request"
import { robotsOnly } from "@/lib/seo/metadata"
import { customerLegacyOrder } from "@/lib/views/account"
import { theme } from "@/theme"
import { routeTo } from "@qticaret/ui/routes"
import { localeOf } from "@qticaret/ui/lib/locale"

// The customer's own record: never indexed, never followed
export async function generateMetadata(): Promise<Metadata> {
  const t = await requestT()
  return robotsOnly("noindex,nofollow", t("legacy_order.page_title"))
}

/**
 * `/hesap/siparisler/onceki/:id` (adr/0042 §4): one order from the shop's
 * previous site, read only, the signed-in customer's own. Another's, an
 * unknown id or a theme that draws no such page: a 404.
 */
export default async function LegacyOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const [t, { id }] = await Promise.all([requestT(), params])
  await requireCustomer(routeTo("accountLegacyOrder", localeOf(t), { id }))
  const Page = theme.LegacyOrderPage
  const view = Page ? await customerLegacyOrder(id, t) : null
  if (!Page || !view) {
    notFound()
  }
  return <Page t={t} view={view} />
}
