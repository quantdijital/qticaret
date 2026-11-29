import { ExternalLink, Power, RotateCcw, Trash2 } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { formatDate } from "@qticaret/admin-ui/lib/format"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useMe } from "@/features/auth/api"
import type { ClosureAction, ProvisioningState } from "@/features/provisioning/api"
import { RESTORE_RUNBOOK } from "@/features/provisioning/components/backup-card"
import type { TenantDetail } from "@/features/tenants/api"
import { closureView } from "@/features/tenants/closure"
import { ClosureDialog } from "./closure-dialog"

const ICONS: Record<ClosureAction, LucideIcon> = {
  close: Power,
  reopen: RotateCcw,
  "remove-setup": Trash2,
  purge: Trash2,
}

/**
 * "Kapatma" on the shop's "Kurulum" tab (F16.11), the owner's alone (the
 * route table's): what can be done now by the shop's status and its
 * retention window (closure.ts), each behind its typed confirmation and a
 * step-up. "Kalıcı sil" shows the day it opens; a shop whose data is gone
 * is restored by the runbook, never from here.
 */
export function ClosureCard({
  shop,
  state,
}: {
  shop: TenantDetail
  state: ProvisioningState | undefined
}) {
  const { t } = useTranslation()
  const me = useMe()
  const [open, setOpen] = useState<ClosureAction | null>(null)
  if (me?.role !== "owner") {
    return null
  }
  const view = closureView(shop, state, new Date())
  if (view.actions.length === 0 && view.notes.length === 0) {
    return null
  }
  return (
    <SectionCard title={t("closure.title")} description={t(view.description, view.values)}>
      {view.actions.length > 0 ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">
          {view.actions.map(({ action, enabled }) => {
            const Icon = ICONS[action]
            return (
              <Button
                key={action}
                variant="outline"
                className={
                  action === "reopen"
                    ? "w-full justify-start"
                    : "w-full justify-start text-destructive"
                }
                disabled={!enabled}
                onClick={() => {
                  setOpen(action)
                }}
              >
                <Icon aria-hidden="true" />
                {t(`closure.actions.${action}`)}
              </Button>
            )
          })}
        </div>
      ) : null}
      {view.notes.length > 0 ? (
        <ul className="mt-3 flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          {view.notes.map((note) => (
            <li key={note.key}>{t(note.key, { date: note.date ? formatDate(note.date) : "" })}</li>
          ))}
        </ul>
      ) : null}
      {view.runbook ? (
        <a
          href={RESTORE_RUNBOOK}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex items-center gap-1 text-[13px] text-primary underline-offset-4 hover:underline"
        >
          {t("closure.runbook")}
          <ExternalLink aria-hidden="true" className="size-3.5" />
        </a>
      ) : null}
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
    </SectionCard>
  )
}
