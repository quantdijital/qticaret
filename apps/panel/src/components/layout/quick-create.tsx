import { useNavigate } from "@tanstack/react-router"
import { BadgePercent, PackagePlus, Plus, ReceiptText, UserPlus } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@qticaret/admin-ui/ui/dropdown-menu"
import { panelScreen, trailOf } from "@/features/panel-map/map"
import type { PanelScreen } from "@/features/panel-map/map"
import { NewCustomerDialog } from "@/features/wholesale/components/new-customer-dialog"
import { useNavAccess } from "./use-nav-access"

/** A page to open, or (the customer) the dialog its list opens. */
type Entry = { key: string; icon: LucideIcon } & (
  { screen: PanelScreen } | { dialog: true; needs: "customers" }
)

const ENTRIES: Entry[] = [
  { key: "product", screen: panelScreen("products.new"), icon: PackagePlus },
  // A payment link is the panel's new order: the customer pays it, the order follows
  { key: "order", screen: panelScreen("paymentLinks.new"), icon: ReceiptText },
  { key: "customer", dialog: true, needs: "customers", icon: UserPlus },
  { key: "campaign", screen: panelScreen("promotions.new"), icon: BadgePercent },
]

/**
 * "+ Yeni": what a shop most often starts from anywhere, each behind the
 * gate of its own page (a role without it does not see it). The pages and
 * the customer dialog are the ones their lists open. Narrow, it is the
 * plus alone.
 */
export function QuickCreate() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const allowed = useNavAccess()
  const [adding, setAdding] = useState(false)
  const entries = ENTRIES.filter((entry) =>
    // A page holds its own gate and those of the pages above it (a payment link, its list's)
    "screen" in entry
      ? [...trailOf(entry.screen), entry.screen].every(allowed)
      : allowed({ needs: entry.needs })
  )
  if (entries.length === 0) {
    return null
  }
  const customers = entries.some((entry) => "dialog" in entry)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="sm"
            className="h-8 gap-1.5 px-2.5 @4xl/topbar:px-3"
            aria-label={t("topbar.create.open")}
          >
            <Plus aria-hidden="true" />
            <span aria-hidden="true" className="hidden @4xl/topbar:inline">
              {t("topbar.create.label")}
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
            {t("topbar.create.open")}
          </DropdownMenuLabel>
          {entries.map((entry) => {
            const Icon = entry.icon
            return (
              <DropdownMenuItem
                key={entry.key}
                onSelect={() => {
                  if ("screen" in entry) {
                    const { path, search } = entry.screen
                    void navigate({ to: path, ...(search ? { search } : {}) })
                  } else {
                    setAdding(true)
                  }
                }}
              >
                <Icon />
                {t(`topbar.create.${entry.key}`)}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      {customers ? <NewCustomerDialog open={adding} onOpenChange={setAdding} /> : null}
    </>
  )
}
