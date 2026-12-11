import type { LucideIcon } from "lucide-react"
import type { Capability } from "@/features/auth/api/staff"
import { panelScreen } from "@/features/panel-map/map"

/** A line of the panel's menu (navigation.ts). */
export interface NavItem {
  key: string
  to: string
  /** Its name: an i18n key (`nav.orders`). */
  label: string
  icon: LucideIcon
  /** Only this path, not its children. */
  exact?: boolean
  /** Shown only while this tenant flag is on (adr/0012). */
  feature?: string
  /**
   * Shown to the owner while that flag is off too, opening the card that
   * turns it on (the AI chat, 2026-12-03); anyone else still needs the flag.
   */
  offerToOwner?: true
  /** Shown only to a role that may (adr/0040); the API refuses the others anyway. */
  needs?: Capability
  /**
   * Its pages, its own list first: open under it, or beside the folded
   * menu's icon. They hold the item's gate besides their own.
   */
  children?: NavItem[]
  /**
   * From a sister page, its link keeps the address's search: a report keeps
   * its period, as the reports' tabs did.
   */
  keepSearch?: true
}

/** The map's screen `key` as a menu line with its icon. */
export function fromMap(
  key: string,
  icon: LucideIcon,
  { exact, children }: { exact?: true; children?: NavItem[] } = {}
): NavItem {
  const screen = panelScreen(key)
  return {
    key,
    to: screen.path,
    label: screen.label,
    icon,
    ...(exact ? { exact } : {}),
    ...(screen.feature ? { feature: screen.feature } : {}),
    ...(screen.needs ? { needs: screen.needs } : {}),
    ...(children ? { children } : {}),
  }
}

/** A page under an item that is no screen of the map of its own (an item's own list). */
export function page(
  key: string,
  to: string,
  label: string,
  icon: LucideIcon,
  extra: Pick<NavItem, "needs" | "keepSearch"> = {}
): NavItem {
  return { key, to, label, icon, ...extra }
}
