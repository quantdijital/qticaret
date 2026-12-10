import {
  Bot,
  Coins,
  CreditCard,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  Package,
  Palette,
  ScrollText,
  Store,
  UserRound,
  Users,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import type { StaffRole } from "@/features/auth/api"

export interface NavItem {
  /** `nav.<key>` in the locale files. */
  key: string
  icon: LucideIcon
  /** Its page; none for a section still to come (shown, not reachable). */
  to?:
    | "/"
    | "/tenants"
    | "/packages"
    | "/payments"
    | "/ai-orders"
    | "/ai-settings"
    | "/releases"
    | "/staff"
    | "/audit-log"
    | "/keys"
    | "/account"
    | "/support"
    | "/appearance"
  /** Who sees it; everyone when not set. The API decides again (route table). */
  roles?: readonly StaffRole[]
  /**
   * A count beside it, asked by its own query: the support requests unread
   * (adr/0061 Ek "Destek talepleri"), the shops whose health is not good
   * (the fleet overview's `unhealthy` view).
   */
  badge?: "support" | "attention"
}

export interface NavGroup {
  /** `nav.groups.<key>`; the first group has no title. */
  key: string | null
  items: NavItem[]
}

const OWNER = ["owner"] as const

/**
 * The control plane's menu (adr/0061 §8), grouped the way staff think
 * (stage one of the redesign): the overview; the shops and their support
 * requests; revenue (plans, payments, credit requests); releases; and
 * the owner's administration (staff, audit log, keys, AI settings). One's
 * own account is the top bar's menu, not here.
 */
export const NAV_GROUPS: readonly NavGroup[] = [
  { key: null, items: [{ key: "dashboard", icon: LayoutDashboard, to: "/" }] },
  {
    key: "shops",
    items: [
      { key: "shops", icon: Store, to: "/tenants", badge: "attention" },
      // adr/0061 Ek "Destek talepleri": the shops' requests, every role reads them
      { key: "support", icon: LifeBuoy, to: "/support", badge: "support" },
    ],
  },
  {
    key: "revenue",
    items: [
      { key: "packages", icon: Package, to: "/packages" },
      { key: "payments", icon: CreditCard, to: "/payments" },
      // adr/0085 K11: the top-up requests, the owner's alone
      { key: "aiOrders", icon: Coins, to: "/ai-orders", roles: OWNER },
    ],
  },
  { key: "release", items: [{ key: "releases", icon: GitBranch, to: "/releases" }] },
  {
    key: "admin",
    items: [
      { key: "staff", icon: Users, to: "/staff", roles: OWNER },
      { key: "audit", icon: ScrollText, to: "/audit-log", roles: OWNER },
      { key: "keys", icon: KeyRound, to: "/keys", roles: OWNER },
      { key: "aiSettings", icon: Bot, to: "/ai-settings", roles: OWNER },
      // adr/0061 Ek 2026-12-10: every member sees the panel's look, the owner changes it
      { key: "appearance", icon: Palette, to: "/appearance" },
    ],
  },
]

export const ACCOUNT_ITEM: NavItem = { key: "account", icon: UserRound, to: "/account" }

/** The groups a role sees, empty ones left out. */
export function navFor(role: StaffRole | null | undefined): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.roles || (role ? item.roles.includes(role) : false)),
  })).filter((group) => group.items.length > 0)
}

/** The item a path belongs to: the longest page that starts it (one's own account too). */
export function activeKey(pathname: string): string | undefined {
  const items = [...NAV_GROUPS.flatMap((group) => group.items), ACCOUNT_ITEM]
  return items
    .filter(
      (item) => item.to && (item.to === "/" ? pathname === "/" : pathname.startsWith(item.to))
    )
    .sort((a, b) => (b.to?.length ?? 0) - (a.to?.length ?? 0))[0]?.key
}
