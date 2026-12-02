import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Label } from "@qticaret/admin-ui/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { useCan } from "@/features/auth/api/staff"
import {
  SELLER_CANCEL_REASONS,
  useCancelMarketplaceLines,
} from "@/features/orders/api/marketplace-packages"
import type {
  MarketplacePackage,
  MarketplacePackageLine,
  SellerCancelReason,
} from "@/features/orders/api/marketplace-packages"
import { errorText } from "@/lib/errors"

const X = "orders.marketplace.cancel"

/**
 * A package's lines with "Tedarik edilemedi" on each one still to send
 * (T-P8): asked first, with the marketplace's reason and its penalty
 * warning; the worker tells the marketplace and the order follows.
 */
export function MarketplaceCancelLines({
  orderId,
  pkg,
  titles,
}: {
  orderId: string
  pkg: MarketplacePackage
  titles: Readonly<Record<string, string>>
}) {
  const { t } = useTranslation()
  const id = useId()
  const canCancel = useCan("orders")
  const cancel = useCancelMarketplaceLines(orderId)
  const [line, setLine] = useState<MarketplacePackageLine | null>(null)
  const [reason, setReason] = useState<SellerCancelReason>("out_of_stock")
  const lines = pkg.lines ?? []
  if (lines.length === 0) {
    return null
  }
  const open = canCancel && pkg.cancellable === true && !pkg.cancel_pending
  const titleOf = (row: MarketplacePackageLine) =>
    (row.line_item_id ? titles[row.line_item_id] : undefined) ?? t(`${X}.line`)
  return (
    <>
      <ul className="flex flex-col gap-1" data-testid="marketplace-package-lines">
        {lines.map((row) => {
          const left = row.quantity - row.cancelled_quantity
          return (
            <li key={row.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate">
                {titleOf(row)} × {row.quantity}
                {row.cancelled_quantity > 0
                  ? ` · ${t(`${X}.cancelled`, { count: row.cancelled_quantity })}`
                  : ""}
              </span>
              {open && left > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={cancel.isPending}
                  onClick={() => {
                    setReason("out_of_stock")
                    setLine(row)
                  }}
                >
                  {t(`${X}.action`)}
                </Button>
              ) : null}
            </li>
          )
        })}
      </ul>
      {pkg.cancel_pending ? (
        <p className="text-xs text-muted-foreground" data-testid="marketplace-cancel-pending">
          {t(`${X}.pending`)}
        </p>
      ) : null}
      {pkg.cancel_error ? (
        <p className="text-xs text-destructive-text">
          {t(`${X}.error`, { text: pkg.cancel_error })}
        </p>
      ) : null}
      <ConfirmDialog
        open={line !== null}
        onOpenChange={(next) => {
          if (!next) setLine(null)
        }}
        title={t(`${X}.title`)}
        description={line ? t(`${X}.description`, { title: titleOf(line) }) : ""}
        confirmLabel={t(`${X}.confirm`)}
        destructive
        onConfirm={() => {
          if (!line) return
          cancel.mutate(
            { package_id: pkg.id, line_ids: [line.id], reason },
            {
              onSuccess: () => toast.success(t(`${X}.queued`)),
              onError: (error) => toast.error(errorText(t, error)),
            }
          )
          setLine(null)
        }}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-reason`}>{t(`${X}.reason`)}</Label>
          <Select
            value={reason}
            onValueChange={(value) => {
              const next = SELLER_CANCEL_REASONS.find((each) => each === value)
              if (next) setReason(next)
            }}
          >
            <SelectTrigger id={`${id}-reason`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SELLER_CANCEL_REASONS.map((each) => (
                <SelectItem key={each} value={each}>
                  {t(`${X}.reasons.${each}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-destructive-text">{t(`${X}.penalty`)}</p>
        </div>
      </ConfirmDialog>
    </>
  )
}
