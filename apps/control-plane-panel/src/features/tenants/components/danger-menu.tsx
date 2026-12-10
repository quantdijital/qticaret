import { Ban, ChevronDown, Power, Trash2 } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { formatDate } from "@qticaret/admin-ui/lib/format"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@qticaret/admin-ui/ui/dropdown-menu"
import { useMe } from "@/features/auth/api"
import { useShopRuns } from "@/features/provisioning/api"
import type { ClosureAction } from "@/features/provisioning/api"
import type { TenantDetail } from "@/features/tenants/api"
import { closureView } from "@/features/tenants/closure"
import { canManageShops } from "@/features/tenants/permissions"
import { moveOf } from "@/features/tenants/status-move"
import { ClosureDialog } from "./closure-dialog"

type Risky = "suspend" | Exclude<ClosureAction, "reopen">
type Closing = Exclude<Risky, "suspend">

const ICONS: Record<Risky, LucideIcon> = {
  suspend: Ban,
  close: Power,
  "remove-setup": Trash2,
  purge: Trash2,
}

/**
 * The shop page's one place for what is hard to undo (stage two, docs/18
 * §10): suspend (owner, operator), close, remove the setup, delete for
 * good (the owner's; closure.ts decides which the shop's state allows).
 * One menu in the header, the same words everywhere. "Askıya al" opens
 * the reason strip under the header (`onSuspend`); the closing steps,
 * with the address to type, keep their red, stepped-up dialog (docs/18
 * §7, one of the dialogs kept). An action the state holds back is shown
 * disabled with why. Nothing to offer: no menu.
 */
export function DangerMenu({ shop, onSuspend }: { shop: TenantDetail; onSuspend: () => void }) {
  const { t } = useTranslation()
  const me = useMe()
  const owner = me?.role === "owner"
  const runs = useShopRuns(shop.tenant.id, owner)
  const [open, setOpen] = useState<Closing | null>(null)
  // The strip takes the focus (its reason): the menu does not put it back on its button
  const toStrip = useRef(false)
  const items: { action: Risky; enabled: boolean }[] = []
  if (canManageShops(me?.role) && moveOf(shop.tenant.status) === "suspend") {
    items.push({ action: "suspend", enabled: true })
  }
  const view = owner ? closureView(shop, runs.data, new Date()) : null
  for (const each of view?.actions ?? []) {
    if (each.action !== "reopen") {
      items.push({ action: each.action, enabled: each.enabled })
    }
  }
  if (items.length === 0) {
    return null
  }
  const notes = items.some((each) => each.action !== "suspend") ? (view?.notes ?? []) : []
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            {t("danger.menu")}
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-72"
          onCloseAutoFocus={(event) => {
            if (toStrip.current) {
              toStrip.current = false
              event.preventDefault()
            }
          }}
        >
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            {t("danger.text")}
          </DropdownMenuLabel>
          {items.map(({ action, enabled }) => {
            const Icon = ICONS[action]
            return (
              <DropdownMenuItem
                key={action}
                variant="destructive"
                disabled={!enabled}
                onSelect={() => {
                  if (action === "suspend") {
                    toStrip.current = true
                    onSuspend()
                  } else {
                    setOpen(action)
                  }
                }}
              >
                <Icon aria-hidden="true" />
                {t(`danger.actions.${action}`)}
              </DropdownMenuItem>
            )
          })}
          {notes.length > 0 ? (
            <ul className="flex flex-col gap-1 border-t px-2 pt-2 pb-1 text-xs leading-5 text-muted-foreground">
              {notes.map((note) => (
                <li key={note.key}>
                  {t(note.key, { date: note.date ? formatDate(note.date) : "" })}
                </li>
              ))}
            </ul>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {open ? (
        <ClosureDialog
          tenantId={shop.tenant.id}
          slug={shop.tenant.slug}
          action={open}
          onClose={() => {
            setOpen(null)
          }}
        />
      ) : null}
    </>
  )
}
