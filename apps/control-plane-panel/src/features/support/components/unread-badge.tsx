import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { SidebarMenuBadge } from "@qticaret/admin-ui/ui/sidebar"
import { supportSummaryQuery } from "@/features/support/api"

/**
 * The menu's count beside "Destek talepleri": requests a shop wrote on
 * since staff last read them, asked every minute. Nothing shows at zero
 * or while the count cannot be read (the page itself says why).
 */
export function SupportUnreadBadge() {
  const { t } = useTranslation()
  const summary = useQuery(supportSummaryQuery())
  const unread = summary.data?.unread ?? 0
  if (unread <= 0) {
    return null
  }
  return (
    <SidebarMenuBadge className="top-2 rounded-full bg-sidebar-primary text-sidebar-primary-foreground peer-hover/menu-button:text-sidebar-primary-foreground peer-data-[active=true]/menu-button:text-sidebar-primary-foreground">
      <span aria-hidden="true">{unread > 99 ? "99+" : formatCount(unread)}</span>
      <span className="sr-only">{t("support.unreadCount", { count: unread })}</span>
    </SidebarMenuBadge>
  )
}
