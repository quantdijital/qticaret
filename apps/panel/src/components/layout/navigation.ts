import {
  AppWindow,
  BadgePercent,
  Blocks,
  ChartColumnBig,
  FileText,
  Files,
  FolderTree,
  Images,
  Layers,
  ListChecks,
  LayoutDashboard,
  LayoutTemplate,
  ListTree,
  Mails,
  MessageSquareText,
  MessagesSquare,
  Package,
  Paintbrush,
  Percent,
  Settings,
  ShoppingBag,
  Store,
  Tag,
  Truck,
  Undo2,
  Users,
  Warehouse,
} from "lucide-react"
import { PANEL_MAP } from "@/features/panel-map/map"
import { fromMap } from "./nav-item"
import type { NavItem } from "./nav-item"
import {
  CUSTOMERS_CHILDREN,
  ORDERS_CHILDREN,
  PROMOTIONS_CHILDREN,
  REPORTS_CHILDREN,
  REVIEWS_CHILDREN,
  WHOLESALE_CHILDREN,
} from "./navigation-children"

export type { NavItem } from "./nav-item"

/**
 * The panel's menu (docs/06 ekran planı): one place for the sidebar, the
 * command menu and its lit item. Each item's path, name and gates come
 * from the panel's map (adr/0079 §4, `@qticaret/types/panel-map`); the menu
 * adds its icon, its place and, for an item with pages of its own, those
 * pages under it (the owner, 2026-12-11: short groups, an icon on every
 * line, the pages of a section one hover away while the menu is folded).
 */

export interface NavGroup {
  /** No label for the first group. */
  key: string | null
  items: NavItem[]
}

export const NAV_GROUPS: NavGroup[] = [
  {
    key: null,
    items: [
      fromMap("dashboard", LayoutDashboard, { exact: true }),
      // Each report a line under Raporlar (the owner, 2026-12-11: near the top, as the overview is)
      fromMap("reports", ChartColumnBig, { children: REPORTS_CHILDREN }),
      // The full-page chat about the shop's data, while the assistant is on (the owner, 2026-12-02);
      // to the owner also while it is off, to turn it on there (2026-12-03)
      { ...fromMap("chat", MessagesSquare), offerToOwner: true },
    ],
  },
  {
    key: "sales",
    items: [
      // The queues and the payment links (adr/0051) under the orders
      fromMap("orders", ShoppingBag, { children: ORDERS_CHILDREN }),
      // Returns, an everyday job, a line of their own
      fromMap("orders.returns", Undo2),
      fromMap("customers", Users, { children: CUSTOMERS_CHILDREN }),
      // ADR-0068: the wholesalers, their levels and orders, apart from the retail customers
      // (the owner, 2026-11-16), for owner and admin while the shop sells wholesale
      fromMap("wholesale", Store, { children: WHOLESALE_CHILDREN }),
      // How orders go out and what they are taxed: menu items, not settings (the owner, 2026-12-12)
      fromMap("shipping", Truck),
      fromMap("taxes", Percent),
    ],
  },
  {
    // What the shop sells and has on hand (the owner, 2026-11-23: each thing under its kind)
    key: "catalog",
    items: [
      fromMap("products", Package),
      // What products are described by, right under them (the owner, 2026-12-12)
      fromMap("attributes", ListChecks),
      fromMap("categories", FolderTree),
      fromMap("brands", Tag),
      // While the shop has collections on (on by default; Ayarlar > Özellikler)
      fromMap("collections", Layers),
      fromMap("inventory", Warehouse),
    ],
  },
  {
    // Bringing customers in and back (the owner, 2026-11-23); SEO is Settings > SEO
    key: "marketing",
    items: [
      fromMap("promotions", BadgePercent, { children: PROMOTIONS_CHILDREN }),
      // adr/0050: bulk e-mail and SMS, the owner's and admin's, while the shop has it on
      fromMap("bulkMessages", Mails),
      // adr/0080: storefront pop-ups while the shop has them on (on by default); every role reads
      fromMap("popups", AppWindow),
      fromMap("reviews", MessageSquareText, { children: REVIEWS_CHILDREN }),
    ],
  },
  {
    // How the storefront looks and what it says (adr/0049): the editor opens full screen
    key: "storefront",
    items: [
      // The storefront's preferences are a panel of it (the owner, 2026-11-16)
      fromMap("themeEditor", Paintbrush),
      // Ready-made and saved looks into the draft (adr/0064): the owner's alone (2026-11-23)
      fromMap("looks", LayoutTemplate),
      fromMap("menus", ListTree),
      // The shop's own pages, found here and written in the theme editor (adr/0073 Ek not 2026-11-20)
      fromMap("pages", Files),
      // The blog: its posts, categories, tags and authors, and the filter pages
      fromMap("content", FileText),
      // Every picture the shop uploaded; the pickers of every image field open it too
      fromMap("media", Images),
    ],
  },
]

/**
 * The menu's foot, above the signed-in person: Eklentiler (every optional
 * capability, with how many need the shop) and Ayarlar.
 */
export const EXTENSIONS_ITEM: NavItem = fromMap("extensions", Blocks)

export const SETTINGS_ITEM: NavItem = fromMap("settings", Settings)

/** The foot's lines, in order. */
export const FOOTER_ITEMS: NavItem[] = [EXTENSIONS_ITEM, SETTINGS_ITEM]

/** The menu's own lines, its pages under them left out: the command menu lists these. */
export const MENU_ITEMS: NavItem[] = [
  ...NAV_GROUPS.flatMap((group) => group.items),
  ...FOOTER_ITEMS,
]

/** Every line of the menu, its pages under an item included. */
export const NAV_LINKS: NavItem[] = MENU_ITEMS.flatMap((item) => [item, ...(item.children ?? [])])

const MAPPED = new Set(PANEL_MAP.map((screen) => screen.key))

/** Every line of the menu that is a screen of the panel's map (map.spec.ts checks them). */
export const ALL_NAV_ITEMS: NavItem[] = NAV_LINKS.filter((item) => MAPPED.has(item.key))

export function isActive(item: NavItem, pathname: string): boolean {
  return item.exact
    ? pathname === item.to
    : pathname === item.to || pathname.startsWith(`${item.to}/`)
}

/** The most specific of these items a path belongs to. */
function bestOf(items: NavItem[], pathname: string): NavItem | undefined {
  return items
    .filter((item) => isActive(item, pathname))
    .reduce<NavItem | undefined>(
      (best, item) => (best && best.to.length >= item.to.length ? best : item),
      undefined
    )
}

/** The longest path of an item or a page under it that a path is on, 0 for none. */
function reach(item: NavItem, pathname: string): number {
  return Math.max(
    0,
    ...[item, ...(item.children ?? [])]
      .filter((each) => isActive(each, pathname))
      .map((each) => each.to.length)
  )
}

/**
 * The menu's line a path lights, a page under it lighting it too: the most
 * specific one, so a settings page under its own item would win over
 * Settings and İade talepleri over Siparişler.
 */
export function itemFor(pathname: string): NavItem | undefined {
  return MENU_ITEMS.reduce<{ item: NavItem | undefined; length: number }>(
    (best, item) => {
      const length = reach(item, pathname)
      return length > best.length ? { item, length } : best
    },
    { item: undefined, length: 0 }
  ).item
}

/** The page under an item a path belongs to, its own list for the item's other pages. */
export function childFor(item: NavItem, pathname: string): NavItem | undefined {
  return bestOf(item.children ?? [], pathname)
}

/** A menu line by key, a page under an item included, for routes that render from the map. */
export function navItem(key: string): NavItem {
  const item = NAV_LINKS.find((candidate) => candidate.key === key)
  if (!item) {
    throw new Error(`no menu item "${key}"`)
  }
  return item
}
