import { useId } from "react"
import { useTranslation } from "react-i18next"
import { NumberField } from "@qticaret/admin-ui/patterns/number-field"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { variantShelf } from "./quick-drafts"
import type { QuickVariant } from "./quick-drafts"

const Q = "products.quickEdit"

// A thumb's room on a phone (docs/18 §9): a field 44 px high, type the phone does not zoom into
const TOUCH = "h-11"
const TOUCH_INPUT = "text-base"

interface FieldProps {
  value: string
  stored: string
  invalid: boolean
  disabled: boolean
  onChange: (text: string) => void
  /** The field's name aloud when the label above is short ("Fiyat" of which variant). */
  ariaLabel?: string | undefined
}

/** The TRY price, typed with the phone's decimal keypad. */
export function PriceField({
  label,
  ...props
}: FieldProps & {
  /** What the field is called aloud and above it. */
  label: string
}) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <NumberField
        id={id}
        decimals={2}
        min={0}
        suffix="₺"
        value={props.value}
        disabled={props.disabled}
        aria-invalid={props.invalid || undefined}
        aria-label={props.ariaLabel}
        className={cn(TOUCH, props.value !== props.stored && "border-primary")}
        inputClassName={TOUCH_INPUT}
        onChange={(event) => {
          props.onChange(event.target.value)
        }}
      />
    </div>
  )
}

/**
 * The shelf count at the shop's location, typed with the number keypad;
 * a variant whose stock is not counted, or a shop without its location,
 * says so instead.
 */
export function StockField({
  label,
  variant,
  locationId,
  ...props
}: FieldProps & {
  label: string
  variant: QuickVariant | null
  locationId: string | null
}) {
  const { t } = useTranslation()
  const id = useId()
  if (!variant?.manage_inventory) {
    return (
      <div className="flex min-w-0 flex-col gap-2">
        <span className="text-sm font-medium">{label}</span>
        <p className={cn("flex items-center text-sm text-muted-foreground", TOUCH)}>
          {t(`${Q}.untrackedHint`)}
        </p>
      </div>
    )
  }
  if (!variantShelf(variant, locationId)) {
    return (
      <div className="flex min-w-0 flex-col gap-2">
        <span className="text-sm font-medium">{label}</span>
        <p className="text-sm text-muted-foreground">{t(`${Q}.noLocation`)}</p>
      </div>
    )
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <NumberField
        id={id}
        min={0}
        value={props.value}
        disabled={props.disabled}
        aria-invalid={props.invalid || undefined}
        aria-label={props.ariaLabel}
        className={cn(TOUCH, props.value !== props.stored && "border-primary")}
        inputClassName={TOUCH_INPUT}
        onChange={(event) => {
          props.onChange(event.target.value.trim())
        }}
      />
    </div>
  )
}

/** Published or draft as one switch across the row: the whole row takes the tap. */
export function PublishedRow({
  checked,
  changed,
  disabled,
  onChange,
}: {
  checked: boolean
  changed: boolean
  disabled: boolean
  onChange: (published: boolean) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div
      className={cn(
        "flex min-h-14 items-center justify-between gap-4 rounded-md border px-4 py-3",
        changed && "border-primary"
      )}
    >
      <Label htmlFor={id} className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <span>{t(`${Q}.published`)}</span>
        <span className="text-xs font-normal text-muted-foreground">
          {t(checked ? `${Q}.publishedOn` : `${Q}.publishedOff`)}
        </span>
      </Label>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  )
}
