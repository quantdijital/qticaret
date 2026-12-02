import { useQuery } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import {
  INVOICE_NUMBER_PATTERN,
  orderMarketplaceQuery,
  useSendInvoiceNumber,
  useRetryPackages,
  useStartPicking,
} from "@/features/orders/api/marketplace-packages"
import type { MarketplacePackage, PushStep } from "@/features/orders/api/marketplace-packages"
import { errorText } from "@/lib/errors"

const M = "orders.marketplace"

const RANK: Readonly<Record<PushStep, number>> = { picking: 1, invoiced: 2, tracking: 3 }
const reached = (pkg: MarketplacePackage, step: PushStep) =>
  Math.max(
    pkg.last_pushed_status ? RANK[pkg.last_pushed_status] : 0,
    pkg.waiting ? RANK[pkg.waiting] : 0
  ) >= RANK[step]

/** One package: what the marketplace was told, what waits, its last refusal. */
function PackageRow({ pkg }: { pkg: MarketplacePackage }) {
  const { t } = useTranslation()
  const tracking = pkg.own_tracking_number ?? pkg.cargo_tracking_number
  return (
    <li className="flex flex-col gap-1 py-2 text-sm" data-testid="marketplace-package">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-muted-foreground">
          {t(`${M}.package`, { id: pkg.remote_package_id })}
        </span>
        <span className="font-medium">{t(`${M}.status.${pkg.last_pushed_status ?? "new"}`)}</span>
      </div>
      {pkg.waiting ? (
        <p className="text-xs text-muted-foreground">
          {t(`${M}.waiting`, { step: t(`${M}.status.${pkg.waiting}`) })}
        </p>
      ) : null}
      {pkg.carrier_name || tracking ? (
        <p className="text-xs text-muted-foreground">
          {[pkg.carrier_name, tracking].filter(Boolean).join(" · ")}
        </p>
      ) : null}
      {pkg.invoice_number ? (
        <p className="text-xs text-muted-foreground">
          {t(`${M}.invoiceNumber`)}: {pkg.invoice_number}
        </p>
      ) : null}
      {pkg.push_error ? (
        <p className="text-xs text-destructive-text" data-testid="marketplace-package-error">
          {t(`${M}.lastError`, { text: pkg.push_error })}
        </p>
      ) : null}
      {pkg.parked ? (
        <p className="text-xs text-destructive-text" data-testid="marketplace-package-parked">
          {t(`${M}.parked`)}
        </p>
      ) : null}
    </li>
  )
}

/** "Fatura numarası": typed, checked as the server does, sent; Vazgeç closes it. */
function InvoiceForm({ orderId, onDone }: { orderId: string; onDone: () => void }) {
  const { t } = useTranslation()
  const send = useSendInvoiceNumber(orderId)
  const [value, setValue] = useState("")
  const typed = value.trim()
  const invalid = typed !== "" && !INVOICE_NUMBER_PATTERN.test(typed)
  return (
    <form
      noValidate
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        send.mutate(typed, {
          onSuccess: () => {
            toast.success(t(`${M}.queued`))
            onDone()
          },
          onError: (error) => toast.error(errorText(t, error)),
        })
      }}
    >
      <Input
        aria-label={t(`${M}.invoiceNumber`)}
        placeholder={t(`${M}.invoicePlaceholder`)}
        maxLength={50}
        value={value}
        aria-invalid={invalid || undefined}
        onChange={(event) => {
          setValue(event.target.value)
        }}
      />
      {invalid ? <p className="text-xs text-destructive-text">{t(`${M}.invoiceInvalid`)}</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="cancel" size="sm" disabled={send.isPending} onClick={onDone}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" size="sm" disabled={typed === "" || invalid || send.isPending}>
          {send.isPending ? <Loader2 className="animate-spin" /> : null}
          {t(`${M}.sendInvoice`)}
        </Button>
      </div>
    </form>
  )
}

/**
 * "Pazaryeri paketi" beside a marketplace order (T-P7a): each package's
 * state on the marketplace (Picking, Invoiced, handed over), what waits
 * for the worker, its last refusal; "Hazırlamaya başla" and the invoice
 * number. Hidden for any other order.
 */
export function MarketplacePackageCard({ orderId }: { orderId: string }) {
  const { t } = useTranslation()
  const { data } = useQuery(orderMarketplaceQuery(orderId))
  const picking = useStartPicking(orderId)
  const retry = useRetryPackages(orderId)
  const [invoicing, setInvoicing] = useState(false)
  if (!data || data.packages.length === 0) {
    return null
  }
  const canPick = data.packages.some((pkg) => !reached(pkg, "picking"))
  const canInvoice = data.packages.some((pkg) => !reached(pkg, "invoiced"))
  const canRetry = data.packages.some((pkg) => pkg.parked === true)
  return (
    <SectionCard title={t(`${M}.title`)} description={t(`${M}.mode.${data.fulfillment_mode}`)}>
      <ul className="flex flex-col divide-y">
        {data.packages.map((pkg) => (
          <PackageRow key={pkg.id} pkg={pkg} />
        ))}
      </ul>
      {invoicing ? (
        <InvoiceForm
          orderId={orderId}
          onDone={() => {
            setInvoicing(false)
          }}
        />
      ) : canPick || canInvoice || canRetry ? (
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          {canRetry ? (
            <Button
              variant="outline"
              size="sm"
              disabled={retry.isPending}
              onClick={() => {
                retry.mutate(undefined, {
                  onSuccess: () => toast.success(t(`${M}.queued`)),
                  onError: (error) => toast.error(errorText(t, error)),
                })
              }}
            >
              {retry.isPending ? <Loader2 className="animate-spin" /> : null}
              {t(`${M}.retry`)}
            </Button>
          ) : null}
          {canPick ? (
            <Button
              variant="outline"
              size="sm"
              disabled={picking.isPending}
              onClick={() => {
                picking.mutate(undefined, {
                  onSuccess: () => toast.success(t(`${M}.queued`)),
                  onError: (error) => toast.error(errorText(t, error)),
                })
              }}
            >
              {picking.isPending ? <Loader2 className="animate-spin" /> : null}
              {t(`${M}.startPicking`)}
            </Button>
          ) : null}
          {canInvoice ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setInvoicing(true)
              }}
            >
              {t(`${M}.enterInvoice`)}
            </Button>
          ) : null}
        </div>
      ) : null}
    </SectionCard>
  )
}
