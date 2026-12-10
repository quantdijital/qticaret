import type { TFunction } from "i18next"
import { useState } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { formatDate } from "@qticaret/admin-ui/lib/format"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useMe } from "@/features/auth/api"
import { canSettle, isOwner } from "@/features/billing/api"
import type { Charge } from "@/features/billing/api"
import { money } from "@/features/billing/words"
import { ChargeActionForm } from "./charge-action-form"
import type { ChargeMode } from "./charge-action-form"

/** The facts a row does not already show: days, list price, how it was settled. */
function chargeFacts(t: TFunction, charge: Charge): [string, ReactNode][] {
  const rows: [string, ReactNode][] = [
    [t("billing.charge.due"), formatDate(charge.due_on)],
    [t("billing.charge.graceEnds"), formatDate(charge.grace_ends_on)],
  ]
  if (charge.amount !== charge.list_amount) {
    rows.push([t("billing.charge.listAmount"), money(charge.list_amount, charge.currency_code)])
    rows.push([t("billing.charge.amountReason"), charge.amount_reason ?? "—"])
  }
  if (charge.status === "paid") {
    rows.push([t("billing.charge.paidOn"), charge.paid_on ? formatDate(charge.paid_on) : "—"])
    rows.push([
      t("billing.charge.method"),
      charge.method ? t(`billing.method.${charge.method}`) : "—",
    ])
    rows.push([t("billing.charge.reference"), charge.reference ?? "—"])
  }
  if (charge.settle_reason) {
    rows.push([
      t("billing.charge.reason"),
      // A charge of nothing is waived by the system as it opens (Ek C16 review M2)
      charge.settle_reason === "billing.zero_amount"
        ? t("billing.charge.zeroAmount")
        : charge.settle_reason,
    ])
  }
  if (charge.settled_by) {
    rows.push([t("billing.charge.settledBy"), charge.settled_by])
  }
  return rows
}

/**
 * A charge opened in its row (Ek C16; docs/18 §7 "Yerinde açılan satır",
 * `?charge=`): the facts the row does not show, and for an open one the
 * actions the role may take; one opens its small form under the facts.
 */
export function ChargeDetail({
  tenantId,
  charge,
  today,
  onDone,
}: {
  tenantId: string
  charge: Charge
  today: string
  onDone: (text: string) => void
}) {
  const { t } = useTranslation()
  const me = useMe()
  const [mode, setMode] = useState<ChargeMode | null>(null)
  const open = charge.status === "open"
  const actions: ChargeMode[] = [
    ...(open && canSettle(me?.role) ? (["pay", "waive", "amount"] as const) : []),
    ...(open && isOwner(me?.role) ? (["void"] as const) : []),
  ]
  return (
    <div className="flex flex-col gap-4 pt-3">
      <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {chargeFacts(t, charge).map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-[13px] text-muted-foreground">{label}</dt>
            <dd className="min-w-0 text-sm wrap-break-word">{value}</dd>
          </div>
        ))}
      </dl>
      {actions.length > 0 && mode === null ? (
        <div className="flex flex-wrap gap-2">
          {actions.map((action) => (
            <Button
              key={action}
              type="button"
              size="sm"
              variant={action === "pay" ? "default" : "outline"}
              className={action === "void" ? "text-destructive" : undefined}
              onClick={() => {
                setMode(action)
              }}
            >
              {t(`billing.actions.${action}.open`)}
            </Button>
          ))}
        </div>
      ) : null}
      {mode ? (
        <ChargeActionForm
          key={mode}
          tenantId={tenantId}
          charge={charge}
          today={today}
          mode={mode}
          onClose={() => {
            setMode(null)
          }}
          onDone={onDone}
        />
      ) : null}
    </div>
  )
}
