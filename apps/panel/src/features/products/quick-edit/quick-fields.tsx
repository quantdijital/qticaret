import { Minus, Plus } from "lucide-react"
import { useId } from "react"
import { useTranslation } from "react-i18next"
import { NumberField } from "@qticaret/admin-ui/patterns/number-field"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { INSET_ROW, InsetRow } from "@/components/mobile/inset-group"
import { variantShelf } from "./quick-drafts"
import type { QuickVariant } from "./quick-drafts"

const Q = "products.quickEdit"
// The product form's bound for a count (quick-drafts.ts)
const MAX_STOCK = 1_000_000

interface FieldProps {
  value: string
  stored: string
  invalid: boolean
  disabled: boolean
  onChange: (text: string) => void
  /** The field's name aloud when the row's label is short ("Fiyat" of which variant). */
  ariaLabel?: string | undefined
}

// A changed value is told by its weight and the ink, not a coloured frame
const changedText = (changed: boolean) => (changed ? "font-semibold" : "")

/**
 * The TRY price as a grouped row (prototype 05): its name on the left,
 * the amount on the right, typed with the phone's decimal keypad.
 */
export function PriceRow({ label, ...props }: FieldProps & { label: string }) {
  const id = useId()
  return (
    <label htmlFor={id} className={INSET_ROW}>
      <InsetRow label={label}>
        <NumberField
          id={id}
          decimals={2}
          min={0}
          suffix="₺"
          enterKeyHint="done"
          placeholder="0,00"
          value={props.value}
          disabled={props.disabled}
          aria-invalid={props.invalid || undefined}
          aria-label={props.ariaLabel}
          className="h-11 w-40 shrink-0 border-0 bg-transparent shadow-none dark:bg-transparent"
          inputClassName={cn(
            "text-right text-base tabular-nums",
            changedText(props.value !== props.stored)
          )}
          onChange={(event) => {
            props.onChange(event.target.value)
          }}
        />
      </InsetRow>
    </label>
  )
}

/** Whole count of a typed text, or null while it is not one. */
const countOf = (text: string): number | null => (/^\d+$/.test(text) ? Number(text) : null)

/**
 * The shelf count at the shop's location as a row with − n + (spec §8:
 * steppers for small counts, 44 px segments); the number itself takes a
 * typed count too. A variant whose stock is not counted, or a shop
 * without its location, says so instead.
 */
export function StockRow({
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
      <div className={INSET_ROW}>
        <InsetRow label={label} value={t(`${Q}.untracked`)} />
      </div>
    )
  }
  if (!variantShelf(variant, locationId)) {
    return (
      <div className={INSET_ROW}>
        <InsetRow label={label} sub={t(`${Q}.noLocation`)} />
      </div>
    )
  }
  const count = countOf(props.value)
  const step = (by: 1 | -1) => {
    const next = Math.min(MAX_STOCK, Math.max(0, (count ?? 0) + by))
    props.onChange(String(next))
  }
  const name = props.ariaLabel ?? label
  return (
    <div className={INSET_ROW}>
      <InsetRow label={<label htmlFor={id}>{label}</label>}>
        <span
          role="group"
          aria-label={name}
          className={cn(
            "flex h-11 shrink-0 items-center rounded-lg bg-muted",
            props.invalid && "ring-1 ring-destructive"
          )}
        >
          <button
            type="button"
            className="flex size-11 items-center justify-center rounded-l-lg outline-none active:bg-foreground/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-40"
            aria-label={t(`${Q}.decrease`, { title: name })}
            disabled={props.disabled || count === null || count <= 0}
            onClick={() => {
              step(-1)
            }}
          >
            <Minus className="size-5" aria-hidden="true" />
          </button>
          <input
            id={id}
            type="text"
            inputMode="numeric"
            enterKeyHint="done"
            autoComplete="off"
            placeholder="0"
            value={props.value}
            disabled={props.disabled}
            aria-invalid={props.invalid || undefined}
            aria-label={name}
            className={cn(
              "h-11 w-14 bg-transparent text-center text-base tabular-nums outline-none",
              changedText(props.value !== props.stored)
            )}
            onChange={(event) => {
              props.onChange(event.target.value.trim())
            }}
          />
          <button
            type="button"
            className="flex size-11 items-center justify-center rounded-r-lg outline-none active:bg-foreground/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-40"
            aria-label={t(`${Q}.increase`, { title: name })}
            disabled={props.disabled || (count !== null && count >= MAX_STOCK)}
            onClick={() => {
              step(1)
            }}
          >
            <Plus className="size-5" aria-hidden="true" />
          </button>
        </span>
      </InsetRow>
    </div>
  )
}

/** Published or draft as one switch across the row: the whole row takes the tap. */
export function PublishedRow({
  checked,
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
    <label htmlFor={id} className={INSET_ROW}>
      <InsetRow
        label={t(`${Q}.published`)}
        sub={t(checked ? `${Q}.publishedOn` : `${Q}.publishedOff`)}
      >
        <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
      </InsetRow>
    </label>
  )
}
