import { House, LayoutGrid, Package, ShoppingBag, Users } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { NAV_GROUPS, SETTINGS_ITEM, itemFor } from "./navigation"
import type { NavItem } from "./navigation"

export type TabKey = "overview" | "orders" | "products" | "customers" | "more"

export interface MobileTab {
  key: TabKey
  /** The tab's root. */
  to: string
  icon: LucideIcon
  /** The menu's item whose gates the tab holds; none for "Daha fazla" (always there). */
  item?: string
}

/**
 * The phone's five tabs (spec §3; adr/0094 §8's four phone jobs and the
 * overflow): fixed order, the rest of the menu under "Daha fazla".
 */
export const MOBILE_TABS: MobileTab[] = [
  { key: "overview", to: "/", icon: House, item: "dashboard" },
  { key: "orders", to: "/orders", icon: ShoppingBag, item: "orders" },
  { key: "products", to: "/products", icon: Package, item: "products" },
  { key: "customers", to: "/customers", icon: Users, item: "customers" },
  { key: "more", to: "/more", icon: LayoutGrid },
]

const TAB_OF_ITEM: Record<string, TabKey> = {
  dashboard: "overview",
  orders: "orders",
  products: "products",
  customers: "customers",
}

/**
 * The tab a path belongs to: its menu item's (an order's page is under
 * Siparişler, a customer group under Müşteriler); anything else is under
 * "Daha fazla" (İade talepleri, reports, settings), a deep link included.
 */
export function tabFor(pathname: string): TabKey {
  // The bell is Özet's (its top bar): its list opens on that tab's stack
  if (pathname === "/notifications") {
    return "overview"
  }
  const item = itemFor(pathname)
  return (item && TAB_OF_ITEM[item.key]) ?? "more"
}

export interface MoreGroup {
  /** Its heading, an i18n key: the menu's group (`nav.groups.*`) or an item with pages; none for the first. */
  title: string | null
  rows: NavItem[]
}

/**
 * "Daha fazla"'s list (spec §3, prototype 06): the menu's groups without
 * what a tab already is, then Ayarlar. An item with pages of its own is a
 * group of them under its name (Raporlar: Özet, Ürünler…; Siparişler: the
 * pages its tab does not hold, payment links among them), so a report
 * named "Ürünler" never reads as the products screen. Only what this
 * person may open (`allowed`, the menu's gates); an empty group goes.
 */
export function moreGroups(allowed: (item: NavItem) => boolean): MoreGroup[] {
  const tabbed = new Set(Object.keys(TAB_OF_ITEM))
  const groups: MoreGroup[] = []
  for (const group of NAV_GROUPS) {
    const items = group.items.filter(allowed)
    const leaves = items.filter((item) => !item.children?.length && !tabbed.has(item.key))
    groups.push({ title: group.key ? `nav.groups.${group.key}` : null, rows: leaves })
    for (const item of items.filter((each) => each.children?.length)) {
      // A tab already opens the item's own list
      const pages = (item.children ?? []).filter(
        (page) => allowed(page) && !(tabbed.has(item.key) && page.to === item.to)
      )
      groups.push({ title: item.label, rows: pages })
    }
  }
  groups.push({ title: null, rows: allowed(SETTINGS_ITEM) ? [SETTINGS_ITEM] : [] })
  return groups.filter((group) => group.rows.length > 0)
}

/**
 * Where a phone's "‹" goes from a screen (2026-12-12), as a native app's
 * stack: a settings page to Ayarlar (some live outside its layout), any
 * other screen that is not a tab's own to the tab it belongs to (Stok to
 * Daha fazla, a new product to Ürünler); a tab's own screen has none.
 * The label is an i18n key.
 */
export function phoneTabBack(path: string): { to: string; label: string } | undefined {
  const pathname = path.length > 1 ? path.replace(/\/$/, "") : path
  if (pathname.startsWith("/settings/")) {
    return { to: "/settings", label: "settings.title" }
  }
  if (MOBILE_TABS.some((tab) => tab.to === pathname)) {
    return undefined
  }
  const key = tabFor(pathname)
  const home = MOBILE_TABS.find((tab) => tab.key === key)
  return home ? { to: home.to, label: `mobile.tabs.${key}` } : undefined
}
