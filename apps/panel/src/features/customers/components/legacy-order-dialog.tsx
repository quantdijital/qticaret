import { useQuery } from "@tanstack/react-query"
import { Archive, Info, UserX } from "lucide-react"
import { useTranslation } from "react-i18next"
import type { AdminLegacyOrder, AdminLegacyOrderSummary } from "@qticaret/types"
import { DetailDialog } from "@qticaret/admin-ui/patterns/detail-dialog"
import { RecordStepper } from "@qticaret/admin-ui/patterns/record-stepper"
import type { RecordSteps } from "@qticaret/admin-ui/patterns/record-stepper"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { DialogBody, DialogSection } from "@qticaret/admin-ui/ui/dialog"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { formatDate, formatMoney } from "@qticaret/admin-ui/lib/format"
import { legacyOrderQuery } from "@/features/customers/api/legacy-orders"
import {
  Addresses,
  ErasedBadge,
  Fact,
  LinesTable,
  Notes,
  OutLink,
  TotalsList,
} from "@/features/customers/components/legacy-order-parts"
import {
  L,
  dateOrNull,
  legacySourceLabel,
  legacyStatusLabel,
  legacyStatusTone,
  splitNotes,
} from "@/features/customers/legacy-orders"
import { errorText } from "@/lib/errors"

function Body({ order }: { order: AdminLegacyOrder }) {
  const { t } = useTranslation()
  const money = (amount: string) => formatMoney(amount, order.currency_code)
  const notes = splitNotes(order.notes)
  const charges = [...order.shipping_lines, ...order.fee_lines]
  const hasPayment =
    Boolean(order.payment_method ?? order.shipping_method ?? order.paid_at ?? order.completed_at) ||
    charges.length > 0
  return (
    <DialogBody>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={legacyStatusTone(order)}>{legacyStatusLabel(t, order)}</StatusBadge>
          {order.erased ? <ErasedBadge /> : null}
        </div>
        {/* Read-only: an archive record, nothing here acts on it */}
        <Alert role="note">
          <Archive aria-hidden="true" />
          <AlertDescription>
            {t(`${L}.archiveNote`, { source: legacySourceLabel(t, order.source) })}
          </AlertDescription>
        </Alert>
        {order.erased ? (
          <Alert role="note">
            <UserX aria-hidden="true" />
            <AlertDescription>{t(`${L}.erasedNote`)}</AlertDescription>
          </Alert>
        ) : null}
        {order.form === "short" ? (
          <p className="text-xs text-muted-foreground">{t(`${L}.shortNote`)}</p>
        ) : null}
      </div>
      {order.lines.length > 0 ? (
        <DialogSection title={t(`${L}.lines.title`, { count: order.lines.length })}>
          <LinesTable order={order} />
        </DialogSection>
      ) : null}
      <DialogSection title={t(`${L}.totals.title`)}>
        <TotalsList order={order} />
      </DialogSection>
      {hasPayment ? (
        <DialogSection title={t(`${L}.payment.title`)}>
          <dl className="flex flex-col gap-1.5">
            <Fact label={t(`${L}.payment.method`)}>{order.payment_method}</Fact>
            <Fact label={t(`${L}.payment.paidAt`)}>{dateOrNull(order.paid_at)}</Fact>
            <Fact label={t(`${L}.payment.shippingMethod`)}>{order.shipping_method}</Fact>
            {charges.map((charge, index) => (
              <Fact key={`${charge.title}-${String(index)}`} label={charge.title}>
                <span className="tabular-nums">{money(charge.total)}</span>
              </Fact>
            ))}
            <Fact label={t(`${L}.payment.completedAt`)}>{dateOrNull(order.completed_at)}</Fact>
          </dl>
        </DialogSection>
      ) : null}
      <Addresses order={order} />
      {order.coupon_lines.length > 0 ? (
        <DialogSection title={t(`${L}.coupons`)}>
          <dl className="flex flex-col gap-1.5">
            {order.coupon_lines.map((coupon, index) => (
              <Fact
                key={`${coupon.code ?? ""}-${String(index)}`}
                label={coupon.code ?? t(`${L}.couponNoCode`)}
              >
                <span className="tabular-nums">−{money(coupon.discount.replace(/^-/, ""))}</span>
              </Fact>
            ))}
          </dl>
        </DialogSection>
      ) : null}
      {order.refunds.length > 0 ? (
        <DialogSection title={t(`${L}.refunds`)}>
          <dl className="flex flex-col gap-1.5">
            {order.refunds.map((refund, index) => (
              <Fact
                key={`${refund.at ?? ""}-${String(index)}`}
                label={
                  [dateOrNull(refund.at), refund.reason].filter(Boolean).join(" · ") ||
                  t(`${L}.refund`)
                }
              >
                <span className="tabular-nums">{money(refund.total.replace(/^-/, ""))}</span>
              </Fact>
            ))}
          </dl>
        </DialogSection>
      ) : null}
      {order.tracking.length > 0 ? (
        <DialogSection title={t(`${L}.tracking`)}>
          <dl className="flex flex-col gap-1.5">
            {order.tracking.map((parcel, index) => (
              <Fact
                key={`${parcel.number}-${String(index)}`}
                label={
                  [parcel.carrier, dateOrNull(parcel.shipped_at)].filter(Boolean).join(" · ") ||
                  t(`${L}.parcel`)
                }
              >
                {parcel.url ? (
                  <OutLink href={parcel.url}>{parcel.number}</OutLink>
                ) : (
                  <span className="tabular-nums">{parcel.number}</span>
                )}
              </Fact>
            ))}
          </dl>
        </DialogSection>
      ) : null}
      {order.invoice ? (
        <DialogSection title={t(`${L}.invoice.title`)}>
          <dl className="flex flex-col gap-1.5">
            <Fact label={t(`${L}.invoice.number`)}>{order.invoice.number}</Fact>
            <Fact label={t(`${L}.invoice.date`)}>{dateOrNull(order.invoice.at)}</Fact>
            {order.invoice.url ? (
              <Fact label={t(`${L}.invoice.file`)}>
                <OutLink href={order.invoice.url}>{t(`${L}.invoice.open`)}</OutLink>
              </Fact>
            ) : null}
          </dl>
        </DialogSection>
      ) : null}
      {order.customer_note ? (
        <DialogSection title={t(`${L}.customerNote`)}>
          <p className="text-sm break-words whitespace-pre-line">{order.customer_note}</p>
        </DialogSection>
      ) : null}
      <Notes customer={notes.customer} staff={notes.staff} />
    </DialogBody>
  )
}

/**
 * One old-platform order in the standard window (docs/18 §7), read-only:
 * its lines, totals, payment and delivery, addresses, coupons, refunds,
 * parcels, invoice and notes (the customer's apart from the shop's own),
 * each part only when the old platform kept it. No footer: an archive
 * record has nothing to do.
 */
export function LegacyOrderDialog({
  customerId,
  order,
  steps,
  onClose,
}: {
  /** The customer whose page lists it; null for the Orders page's whole archive. */
  customerId: string | null
  /** The list's row; null while closed. */
  order: AdminLegacyOrderSummary | null
  steps: RecordSteps
  onClose: () => void
}) {
  const { t } = useTranslation()
  const query = useQuery({
    ...legacyOrderQuery(customerId, order?.id ?? ""),
    enabled: order !== null,
  })
  const detail = query.data?.id === order?.id ? query.data : undefined
  return (
    <DetailDialog
      open={order !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
      size="lg"
      pane
      title={order ? t(`${L}.orderTitle`, { number: order.number }) : t(`${L}.title`)}
      description={
        order
          ? [formatDate(order.placed_at), legacySourceLabel(t, order.source)].join(" · ")
          : undefined
      }
      headerAction={
        <RecordStepper {...steps} previousLabel={t(`${L}.previous`)} nextLabel={t(`${L}.next`)} />
      }
    >
      {detail ? (
        <Body order={detail} />
      ) : query.isError ? (
        <DialogBody>
          <Alert variant="destructive">
            <Info aria-hidden="true" />
            <AlertDescription>{errorText(t, query.error)}</AlertDescription>
          </Alert>
        </DialogBody>
      ) : (
        <DialogBody>
          <Skeleton className="h-48" />
        </DialogBody>
      )}
    </DetailDialog>
  )
}
