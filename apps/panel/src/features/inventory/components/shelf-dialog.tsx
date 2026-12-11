import { Link } from "@tanstack/react-router"
import { ArrowRight } from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { NumberField } from "@qticaret/admin-ui/patterns/number-field"
import { RecordStepper } from "@qticaret/admin-ui/patterns/record-stepper"
import type { RecordSteps } from "@qticaret/admin-ui/patterns/record-stepper"
import { useDiscardGuard } from "@qticaret/admin-ui/patterns/use-discard-guard"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { Label } from "@qticaret/admin-ui/ui/label"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { useSetStock } from "@/features/inventory/api/stock"
import type { StockItem } from "@/features/inventory/api/stock"
import { AvailableBadge } from "@/features/inventory/components/available-badge"
import { DIGITS } from "@/features/inventory/drafts"
import { errorText } from "@/lib/errors"

const I = "inventory.quick"

interface ShelfDialogProps {
  /** The item open in the window; null while it is closed. */
  item: StockItem | null
  steps: RecordSteps
  locationId: string | null
  /** What the list's field holds for it, typed and not saved yet. */
  draft: string | undefined
  /** Saved: the list's own typed count for it goes. */
  onSaved: (id: string) => void
  onClose: () => void
}

/**
 * The phone's shelf count (adr/0094 §8): a tap on a stock row opens its
 * count in the standard window (a sheet from the bottom on a phone),
 * typed with the number keypad and saved at once, through the list's
 * own save and its rule for a count.
 */
export function ShelfDialog({
  item,
  steps,
  locationId,
  draft,
  onSaved,
  onClose,
}: ShelfDialogProps) {
  const { t } = useTranslation()
  const id = useId()
  const save = useSetStock()
  const level = item?.levels.find((row) => row.location_id === locationId)
  const current = String(level?.stocked_quantity ?? 0)
  // What is typed belongs to the item on screen; another one starts from its row
  const [typed, setTyped] = useState<{ id: string; text: string } | null>(null)
  const text = item && typed?.id === item.id ? typed.text : (draft ?? current)
  const dirty = item !== null && text !== current
  const invalid = !DIGITS.test(text)
  const guard = useDiscardGuard(dirty)
  const name = item?.variant?.product?.title ?? item?.title ?? item?.sku ?? ""
  const close = () => {
    setTyped(null)
    onClose()
  }
  const submit = () => {
    if (!item || !locationId || invalid) {
      return
    }
    save.mutate(
      {
        locationId,
        edits: [{ inventoryItemId: item.id, quantity: Number(text), hasLevel: Boolean(level) }],
      },
      {
        onSuccess: () => {
          onSaved(item.id)
          toast.success(t("inventory.saved", { count: 1 }))
          close()
        },
        onError: (failure) => toast.error(errorText(t, failure)),
      }
    )
  }
  const product = item?.variant?.product
  return (
    <FormDialog
      open={item !== null}
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
      title={t(`${I}.title`)}
      description={[name, item?.variant?.title, item?.sku].filter(Boolean).join(" · ")}
      size="sm"
      guard={guard}
      headerAction={
        <RecordStepper
          {...steps}
          disabled={save.isPending}
          onGo={(to) => {
            guard.guard(() => {
              setTyped(null)
              steps.onGo(to)
            })
          }}
          previousLabel={t("inventory.history.previous")}
          nextLabel={t("inventory.history.next")}
        />
      }
      dirty={dirty}
      saving={save.isPending}
      canSubmit={!invalid && locationId !== null}
      onSubmit={submit}
    >
      {item ? (
        <DialogBody>
          <div className="flex flex-col gap-2">
            <Label htmlFor={id}>{t("inventory.columns.shelf")}</Label>
            <NumberField
              id={id}
              min={0}
              value={text}
              disabled={save.isPending || !locationId}
              aria-invalid={invalid || undefined}
              className={cn("h-11", dirty && "border-primary")}
              inputClassName="text-base"
              onChange={(event) => {
                setTyped({ id: item.id, text: event.target.value.trim() })
              }}
            />
            <p className="text-xs text-muted-foreground">
              {t(locationId ? `${I}.shelfHint` : "inventory.noLocation")}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div className="flex flex-col gap-1">
              <dt className="text-muted-foreground">{t("inventory.columns.available")}</dt>
              <dd>
                <AvailableBadge available={item.available} threshold={item.threshold} />
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-muted-foreground">{t("inventory.columns.reserved")}</dt>
              <dd className="tabular-nums">
                {formatCount(item.levels.reduce((sum, row) => sum + row.reserved_quantity, 0))}
              </dd>
            </div>
          </dl>
          {product ? (
            <Link
              to="/products/$id"
              params={{ id: product.id }}
              className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium text-primary-text hover:underline"
            >
              {t(`${I}.openProduct`)}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          ) : null}
        </DialogBody>
      ) : null}
    </FormDialog>
  )
}
