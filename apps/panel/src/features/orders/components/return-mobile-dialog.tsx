import { Link } from "@tanstack/react-router"
import { Ellipsis } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { ActionSheet } from "@qticaret/admin-ui/patterns/action-sheet"
import {
  INSET_PRESS_CLASS,
  InsetRow,
  InsetSection,
  InsetValueRow,
  MobileSummary,
  StepStrip,
} from "@qticaret/admin-ui/patterns/inset-group"
import type { StepState } from "@qticaret/admin-ui/patterns/inset-group"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@qticaret/admin-ui/ui/dialog"
import {
  formatCount,
  formatDateTime,
  formatMoney,
  formatRelative,
} from "@qticaret/admin-ui/lib/format"
import type { ReturnRequest } from "@/features/orders/api/returns"
import { useReturnActionItems } from "@/features/orders/components/return-actions"
import type { Open } from "@/features/orders/components/return-actions"
import { ReturnFacts, RequestWithdrawalBadges } from "@/features/orders/components/return-facts"
import { differenceText } from "@/features/orders/exchange-text"
import { RETURN_TONE, returnCodeText } from "@/features/orders/return-rules"

const R = "orders.returns"
const RETURN_STEPS = ["requested", "approved", "received", "refunded"] as const
const EXCHANGE_STEPS = ["requested", "approved", "received"] as const

/**
 * A request's steps from where it stands: asked, approved, received, paid
 * back (a swap ends at received). A turned-down or cancelled request has
 * no current step: what it reached stays done.
 */
export function returnSteps(request: ReturnRequest): { key: string; state: StepState }[] {
  const steps = request.kind === "exchange" ? EXCHANGE_STEPS : RETURN_STEPS
  const reached: Record<string, boolean> = {
    requested: true,
    approved: ["approved", "received", "refunded"].includes(request.status),
    received: ["received", "refunded"].includes(request.status) || Boolean(request.received_at),
    refunded: request.status === "refunded",
  }
  const stopped = request.status === "rejected" || request.status === "canceled"
  const current = stopped ? -1 : steps.findIndex((key) => !reached[key])
  return steps.map((key, index) => ({
    key,
    state: reached[key] ? "done" : index === current ? "current" : "todo",
  }))
}

/**
 * A return or exchange request on a phone (spec §17 "İade talebi
 * detayı"): its state and age, what goes back in money (or the swap's
 * difference) large, why · what · how many, its steps; the facts the law
 * asks for; the way to its order. Its first two actions (approve and turn
 * down, receive and take back) stand in the sheet's foot, the rest behind
 * "…" as an action sheet. The same actions as the wide screen's menu.
 */
export function ReturnMobileDialog({
  request,
  onClose,
  onOpen,
}: {
  request: ReturnRequest | null
  onClose: () => void
  onOpen: (open: Open) => void
}) {
  const { t } = useTranslation()
  return (
    <Dialog
      open={request !== null}
      onOpenChange={(next) => {
        if (!next) {
          onClose()
        }
      }}
    >
      <DialogContent size="md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>
            {t(`${R}.dialogTitle`, { number: request?.order_display_id ?? "—" })}
          </DialogTitle>
        </DialogHeader>
        {request ? <Body request={request} onClose={onClose} onOpen={onOpen} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function Body({
  request,
  onClose,
  onOpen,
}: {
  request: ReturnRequest
  onClose: () => void
  onOpen: (open: Open) => void
}) {
  const { t } = useTranslation()
  const [more, setMore] = useState(false)
  const { items, busy } = useReturnActionItems(request, (next) => {
    onClose()
    onOpen(next)
  })
  const units = request.items.reduce((sum, line) => sum + line.quantity, 0)
  const value = request.refund_amount
    ? formatMoney(request.refund_amount, "try")
    : request.kind === "exchange"
      ? differenceText(t, request.difference)
      : t(`${R}.status.${request.status}`)
  const line = [
    t(`${R}.reasons.${request.reason}`),
    t(`${R}.open.${request.kind}`),
    t("mobile.order.units", { count: units, units: formatCount(units) }),
  ].join(" · ")
  const [first, second, ...rest] = items
  const moreLabel = t(`${R}.actions`)
  const code = returnCodeText(request)
  return (
    <>
      <DialogBody>
        <MobileSummary
          status={
            <>
              <StatusBadge tone={RETURN_TONE[request.status]}>
                {t(`${R}.status.${request.status}`)}
              </StatusBadge>
              <RequestWithdrawalBadges request={request} />
            </>
          }
          time={
            <time dateTime={request.created_at} title={formatDateTime(request.created_at)}>
              {formatRelative(request.created_at)}
            </time>
          }
          value={value}
          line={line}
        >
          <StepStrip
            label={t("mobile.order.stepsLabel")}
            steps={returnSteps(request).map((step) => ({
              ...step,
              label: t(`mobile.returns.steps.${step.key}`),
            }))}
          />
        </MobileSummary>
        {code ? (
          <InsetSection>
            <InsetValueRow label={t(`${R}.columns.code`)} value={code} muted />
          </InsetSection>
        ) : null}
        <ReturnFacts request={request} />
        <InsetSection>
          <Link to="/orders/$id" params={{ id: request.order_id }} className={INSET_PRESS_CLASS}>
            <InsetRow title={t("orders.queueDialog.openOrder")} chevron />
          </Link>
        </InsetSection>
      </DialogBody>
      {first ? (
        <DialogFooter className="flex-row">
          {rest.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={moreLabel}
              title={moreLabel}
              className="size-12.5 shrink-0 rounded-xl"
              onClick={() => {
                setMore(true)
              }}
            >
              <Ellipsis />
            </Button>
          ) : null}
          {second ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              className="h-12.5 min-w-0 flex-1 rounded-xl text-base"
              onClick={second.run}
            >
              {second.label}
            </Button>
          ) : null}
          <Button
            type="button"
            disabled={busy}
            className="h-12.5 min-w-0 flex-1 rounded-xl text-base"
            onClick={first.run}
          >
            {first.label}
          </Button>
          <ActionSheet open={more} onOpenChange={setMore} title={moreLabel}>
            {rest.map((item) => (
              <Button
                key={item.key}
                type="button"
                variant="secondary"
                onClick={() => {
                  setMore(false)
                  item.run()
                }}
              >
                {item.label}
              </Button>
            ))}
          </ActionSheet>
        </DialogFooter>
      ) : null}
    </>
  )
}
