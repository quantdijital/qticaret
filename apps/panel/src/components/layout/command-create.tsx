import { BadgePercent, Link2, PackagePlus, UserPlus } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useTranslation } from "react-i18next"
import { CommandGroup, CommandItem } from "@qticaret/admin-ui/ui/command"
import { panelScreen, trailOf } from "@/features/panel-map/map"
import type { PanelScreen } from "@/features/panel-map/map"
import type { useNavAccess } from "./use-nav-access"

/** A page to open, or (the customer) the dialog its list opens. */
type Entry = { key: string; icon: LucideIcon } & (
  { screen: PanelScreen } | { dialog: true; needs: "customers" }
)

const ENTRIES: Entry[] = [
  { key: "product", screen: panelScreen("products.new"), icon: PackagePlus },
  { key: "paymentLink", screen: panelScreen("paymentLinks.new"), icon: Link2 },
  { key: "customer", dialog: true, needs: "customers", icon: UserPlus },
  { key: "campaign", screen: panelScreen("promotions.new"), icon: BadgePercent },
]

/**
 * ⌘K's "Oluştur": what a shop most often starts from anywhere (the owner,
 * 2026-12-12: not a button in the top bar), each behind the gate of its own
 * page; the pages and the customer dialog are the ones their lists open.
 * Once typing, the pages are found among the screens; the customer stays.
 */
export function CreateGroup({
  allowed,
  typing,
  onScreen,
  onCustomer,
}: {
  allowed: ReturnType<typeof useNavAccess>
  typing: boolean
  onScreen: (screen: PanelScreen) => void
  onCustomer: () => void
}) {
  const { t } = useTranslation()
  const entries = ENTRIES.filter((entry) =>
    // A page holds its own gate and those of the pages above it (a payment link, its list's)
    "screen" in entry
      ? !typing && [...trailOf(entry.screen), entry.screen].every(allowed)
      : allowed({ needs: entry.needs })
  )
  if (entries.length === 0) {
    return null
  }
  return (
    <CommandGroup heading={t("command.create.heading")}>
      {entries.map((entry) => {
        const Icon = entry.icon
        const label = t(`command.create.${entry.key}`)
        return (
          <CommandItem
            key={entry.key}
            value={`${t("command.create.heading")} ${label}`}
            onSelect={() => {
              if ("screen" in entry) {
                onScreen(entry.screen)
              } else {
                onCustomer()
              }
            }}
          >
            <Icon />
            {label}
          </CommandItem>
        )
      })}
    </CommandGroup>
  )
}
