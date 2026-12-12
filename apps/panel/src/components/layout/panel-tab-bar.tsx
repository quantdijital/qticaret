import { useQuery } from "@tanstack/react-query"
import { useRouter, useRouterState } from "@tanstack/react-router"
import { useEffect } from "react"
import { useTranslation } from "react-i18next"
import { useActionBarShown } from "@qticaret/admin-ui/hooks/use-action-bar"
import { TabBar } from "@qticaret/admin-ui/patterns/tab-bar"
import type { TabBarItem } from "@qticaret/admin-ui/patterns/tab-bar"
import { useKeyboardOpen } from "@qticaret/admin-ui/hooks/use-keyboard-open"
import { useSelectMode } from "@qticaret/admin-ui/hooks/use-select-mode"
import { useIsMobile } from "@qticaret/admin-ui/hooks/use-mobile"
import { tasksQuery } from "@/features/dashboard/api/tasks"
import { returnRequestsQuery } from "@/features/orders/api/returns"
import { MOBILE_TABS, tabFor } from "./mobile-tabs"
import type { TabKey } from "./mobile-tabs"
import { navItem } from "./navigation"
import { restoreTabScroll, saveTabScroll, savedTabScroll, usePhoneBack } from "./tab-scroll"
import { useNavAccess } from "./use-nav-access"

const STACK_KEY = "qt.tab."

/** Where a tab was left this session; its root when never or not readable. */
function lastOf(key: TabKey, root: string): string {
  try {
    return window.sessionStorage.getItem(STACK_KEY + key) ?? root
  } catch {
    return root
  }
}

function remember(key: TabKey, href: string) {
  try {
    window.sessionStorage.setItem(STACK_KEY + key, href)
  } catch {
    // Private mode without storage: each tab opens on its root
  }
}

// Full-height screens with a composer of their own: no tab bar under them (spec §3)
const BARE = ["/chat"]

/**
 * Our five tabs on a phone (spec §3): Özet, Siparişler (orders to ship on
 * it), Ürünler, Müşteriler, Daha fazla (open return requests on it). A tab
 * the role may not open is left out. Each tab keeps the screen it was left
 * on; the current tab tapped goes back to its root, tapped on its root goes
 * to the top. It steps aside for an action bar, the keyboard and the chat.
 */
export function PanelTabBar() {
  const { t } = useTranslation()
  const router = useRouter()
  const mobile = useIsMobile()
  const location = useRouterState({ select: (state) => state.location })
  const href = location.href
  const current = tabFor(location.pathname)
  const allowed = useNavAccess()
  const actionBar = useActionBarShown()
  const keyboard = useKeyboardOpen()
  const picking = useSelectMode().active
  const ordersOpen = allowed(navItem("orders"))
  const returnsOpen = allowed(navItem("orders.returns"))
  const tasks = useQuery({ ...tasksQuery(), enabled: mobile && ordersOpen })
  const returns = useQuery({
    ...returnRequestsQuery({ status: "requested" }),
    enabled: mobile && returnsOpen,
  })
  useEffect(() => {
    remember(current, href)
  }, [current, href])
  usePhoneBack()

  const badges: Partial<Record<TabKey, number | undefined>> = {
    orders: ordersOpen ? tasks.data?.to_ship : undefined,
    more: returnsOpen ? returns.data?.count : undefined,
  }
  const items: TabBarItem[] = MOBILE_TABS.filter(
    (tab) => !tab.item || allowed(navItem(tab.item))
  ).map((tab) => ({
    key: tab.key,
    href: tab.key === current ? tab.to : lastOf(tab.key, tab.to),
    label: t(`mobile.tabs.${tab.key}`),
    icon: tab.icon,
    badge: badges[tab.key],
  }))
  const bare = BARE.some(
    (path) => location.pathname === path || location.pathname.startsWith(`${path}/`)
  )
  return (
    <TabBar
      items={items}
      current={current}
      hidden={actionBar || keyboard || bare || picking}
      onSelect={(item, event) => {
        // A new tab or window opens the link as it is
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) {
          return
        }
        event.preventDefault()
        const root = MOBILE_TABS.find((tab) => tab.key === item.key)?.to ?? "/"
        if (item.key === current && location.pathname === root) {
          window.scrollTo({ top: 0, behavior: "smooth" })
          return
        }
        // Each tab keeps its place: this one's is kept, the next one's comes back
        saveTabScroll(current, href)
        const y = item.key === current ? null : savedTabScroll(item.key, item.href)
        if (y !== null) {
          // After the router has drawn the screen and set its own scroll (the top, a new entry)
          const off = router.subscribe("onRendered", () => {
            off()
            restoreTabScroll(y)
          })
        }
        router.history.push(item.href)
      }}
    />
  )
}
