import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { SidebarMenuBadge } from "@qticaret/admin-ui/ui/sidebar"
import { fleetOverviewQuery } from "@/features/dashboard/api"

/**
 * The menu's count beside "Mağazalar": the shops whose health is not good
 * (the fleet overview's `unhealthy` view, read every minute), in the
 * warning colour; nothing at zero or while it cannot be read.
 */
export function AttentionBadge() {
  const { t } = useTranslation()
  const overview = useQuery(fleetOverviewQuery())
  const count = overview.data?.views.unhealthy ?? 0
  if (count <= 0) {
    return null
  }
  return (
    <SidebarMenuBadge className="top-2 rounded-full bg-warning text-warning-foreground peer-hover/menu-button:text-warning-foreground peer-data-[active=true]/menu-button:text-warning-foreground">
      <span aria-hidden="true">{count > 99 ? "99+" : formatCount(count)}</span>
      <span className="sr-only">{t("nav.attentionCount", { count })}</span>
    </SidebarMenuBadge>
  )
}
