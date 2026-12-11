import {
  Bell,
  Construction,
  CreditCard,
  FileClock,
  FileText,
  Gauge,
  Import,
  KeyRound,
  LifeBuoy,
  ListChecks,
  Megaphone,
  Scale,
  Palette,
  Plug,
  Search,
  Sparkles,
  ShieldCheck,
  ShoppingBag,
  Store,
  ToggleRight,
  Truck,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import type { Capability } from "@/features/auth/api/staff"
import { CHANNEL_FLAGS, CHANNEL_PATHS, soldChannels } from "@/features/marketplaces/channels"
import { purchasesAllowed } from "@/lib/connection"

const MARKETPLACE_FLAGS = Object.values(CHANNEL_FLAGS)

/** Pazaryerleri leads to the first channel the package sells, not always Trendyol's page. */
const leadsTo = (section: SettingsSection, flagOn: (key: string) => boolean): SettingsSection => {
  if (section.key !== "marketplaces") {
    return section
  }
  const [first] = soldChannels(flagOn)
  return first ? { ...section, to: CHANNEL_PATHS[first] } : section
}

const anyOn = (flag: string | readonly string[], flagOn: (key: string) => boolean): boolean =>
  typeof flag === "string" ? flagOn(flag) : flag.some(flagOn)

export interface SettingsSection {
  key: string
  to: string
  icon: LucideIcon
  /** Offered only to a role that may (adr/0040); the API refuses the others anyway. */
  needs?: Capability
  /** Pages of the section that live under another path (an SMS provider's page). */
  also?: readonly string[]
  /**
   * Offered only while this feature flag is on (adr/0012), or any of these
   * (the marketplaces: one flag per channel); hidden while unknown.
   */
  flag?: string | readonly string[]
}

export interface SettingsGroup {
  key: string
  sections: readonly SettingsSection[]
}

/**
 * Settings by what they are about (the shop, selling and delivery, talking
 * to customers, the system), so the list reads as a few groups, not one
 * long row. A subject's parts are tabs of one page (the owner, 2026-10-31):
 * accounting sits with invoices, warehouses with shipping, SMS with e-mail. Each key names its text: `settings.groups.*`, `settings.sections.*`.
 */
export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  {
    key: "shop",
    sections: [
      { key: "store", to: "/settings/store", icon: Store, needs: "settings" },
      // adr/0053: everyone sees whether the storefront is dark; only the owner turns it
      { key: "maintenance", to: "/settings/maintenance", icon: Construction },
      { key: "appearance", to: "/settings/appearance", icon: Palette, needs: "settings" },
      // The shop's one SEO home (the owner, 2026-11-23): its daily work for everyone, as under
      // Pazarlama before; its settings are tabs only for those who may change them
      { key: "seo", to: "/settings/seo", icon: Search },
      { key: "attributes", to: "/settings/attributes", icon: ListChecks, needs: "settings" },
      // F13.1: the contracts and policies the shop's customers read
      { key: "legal", to: "/settings/legal", icon: Scale, needs: "settings" },
    ],
  },
  {
    key: "selling",
    sections: [
      { key: "payments", to: "/settings/payments", icon: CreditCard, needs: "settings" },
      // F8 and F11.5: invoices and the accountant's side, in tabs (the owner, 2026-10-31)
      { key: "einvoice", to: "/settings/einvoice", icon: FileText, needs: "settings" },
      // Carriers, options, returns and warehouses, in tabs
      { key: "shipping", to: "/settings/shipping", icon: Truck, needs: "settings" },
      // adr/0092: the marketplaces the shop sells on, Trendyol first
      {
        key: "marketplaces",
        to: "/settings/marketplaces/trendyol",
        icon: ShoppingBag,
        needs: "settings",
        also: ["/settings/marketplaces"],
        // Only with a channel the package sells (one flag each): an empty page helps no one
        flag: MARKETPLACE_FLAGS,
      },
    ],
  },
  {
    key: "messages",
    sections: [
      // E-mail and SMS together, in tabs
      {
        key: "notifications",
        to: "/settings/notifications",
        icon: Bell,
        needs: "settings",
        also: ["/settings/sms"],
      },
      { key: "marketing", to: "/settings/marketing", icon: Megaphone, needs: "settings" },
    ],
  },
  {
    key: "system",
    sections: [
      // adr/0061 Ek C14: the package, limits and payment; owner and admin (the API's own rule)
      ...(purchasesAllowed()
        ? [
            {
              key: "subscription",
              to: "/settings/subscription",
              icon: Gauge,
              needs: "settings",
            } as const,
          ]
        : []),
      // adr/0061 Ek "Destek talepleri": requests to the platform, the owner's alone
      { key: "support", to: "/settings/support", icon: LifeBuoy, needs: "support" },
      // One's own account, the team (a tab for those who may see it) and fraud, in tabs
      // (the owner, 2026-11-23: Ekip joined Güvenlik)
      { key: "security", to: "/settings/security", icon: ShieldCheck },
      { key: "integrations", to: "/settings/integrations", icon: Plug, needs: "settings" },
      // adr/0071 §13: the AI services and their use; the owner connects, the admin tests and reads
      { key: "ai", to: "/settings/ai", icon: Sparkles, needs: "settings" },
      { key: "api", to: "/settings/api", icon: KeyRound, needs: "keys" },
      { key: "features", to: "/settings/features", icon: ToggleRight, needs: "settings" },
      // F14: moving the shop in from its old platform, the owner's alone
      { key: "migration", to: "/settings/migration", icon: Import, needs: "migration" },
      // The audit log and the long jobs, in tabs (the owner, 2026-11-23); a role without the
      // log sees neither (the owner, 2026-11-23: "işler görünmeyen rollerde gösterilmesine gerek yok")
      { key: "audit", to: "/settings/audit", icon: FileClock, needs: "audit" },
    ],
  },
]

/**
 * The groups with the sections a role is offered and the package has
 * (a section behind a flag shows once the flag reads on); a group left
 * empty goes.
 */
export function visibleGroups(
  can: (capability: Capability) => boolean,
  flagOn: (key: string) => boolean = () => true
): readonly SettingsGroup[] {
  return SETTINGS_GROUPS.map((group) => ({
    ...group,
    sections: group.sections
      .filter(
        (section) =>
          (!section.needs || can(section.needs)) && (!section.flag || anyOn(section.flag, flagOn))
      )
      .map((section) => leadsTo(section, flagOn)),
  })).filter((group) => group.sections.length > 0)
}

/** Whether the page at `pathname` belongs to the section. */
export const inSection = (pathname: string, section: SettingsSection): boolean =>
  [section.to, ...(section.also ?? [])].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`)
  )

/** The group the page at `pathname` belongs to; none on the settings home. */
export const groupOf = (pathname: string): SettingsGroup | undefined =>
  SETTINGS_GROUPS.find((group) => group.sections.some((section) => inSection(pathname, section)))
