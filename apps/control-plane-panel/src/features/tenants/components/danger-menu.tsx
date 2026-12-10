import { Ban, ChevronDown, Power, Trash2 } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useState } from "react"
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
import { MoveDialog } from "./status-actions"

type Risky = "suspend" | Exclude<ClosureAction, "reopen">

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
 * One menu in the header, the same words everywhere, each opening its
 * red, reasoned, stepped-up dialog. An action the state holds back is
 * shown disabled with why. Nothing to offer: no menu.
 */
export function DangerMenu({ shop }: { shop: TenantDetail }) {
  const { t } = useTranslation()
  const me = useMe()
  const owner = me?.role === "owner"
  const runs = useShopRuns(shop.tenant.id, owner)
  const [open, setOpen] = useState<Risky | null>(null)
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
        <DropdownMenuContent align="end" className="w-72">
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
                  setOpen(action)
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
      {open === "suspend" ? (
        <MoveDialog
          tenantId={shop.tenant.id}
          move="suspend"
          onClose={() => {
            setOpen(null)
          }}
        />
      ) : open ? (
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
