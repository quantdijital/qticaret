import { useQuery } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { formatDate, formatMoney } from "@qticaret/admin-ui/lib/format"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { foreignPricesQuery, useSetForeignPrice } from "@/features/products/api/foreign-prices"
import type { ForeignPriceVariant } from "@/features/products/api/foreign-prices"
import { centsOf, foreignPricesShown, typedOf } from "@/features/products/foreign-price"
import { errorText } from "@/lib/errors"

const F = "products.foreignPrice"

/** One variant: the rate's price read-only, the hand-set price typed, saved or cleared. */
function VariantRow({
  productId,
  variant,
  currency,
  named,
}: {
  productId: string
  variant: ForeignPriceVariant
  currency: string
  /** More than one variant: each row says which. */
  named: boolean
}) {
  const { t } = useTranslation()
  const save = useSetForeignPrice(productId)
  const [typed, setTyped] = useState(() => typedOf(variant.manual))
  const [invalid, setInvalid] = useState(false)
  const code = currency.toUpperCase()
  const manualCents = variant.manual === null ? null : Math.round(variant.manual * 100)
  const unchanged = manualCents !== null && centsOf(typed) === manualCents
  const id = `foreign-price-${variant.id}`
  const name = [variant.title, variant.sku].filter(Boolean).join(" · ") || variant.id
  const submit = (amount: number | null) => {
    save.mutate(
      { variant_id: variant.id, currency_code: currency, amount },
      {
        onSuccess: (answer) => {
          const now = answer.variants.find((each) => each.id === variant.id)
          setTyped(typedOf(now?.manual ?? null))
          toast.success(t(amount === null ? `${F}.cleared` : `${F}.saved`))
        },
        onError: (error) => toast.error(errorText(t, error)),
      }
    )
  }
  const onSave = () => {
    const cents = centsOf(typed)
    setInvalid(cents === null)
    if (cents !== null) {
      submit(cents)
    }
  }
  return (
    <div className="flex flex-col gap-3">
      {named ? <p className="text-sm font-medium">{name}</p> : null}
      <p className="text-sm text-muted-foreground">
        {variant.rate_price === null
          ? t(`${F}.noRatePrice`)
          : t(`${F}.ratePrice`, { price: formatMoney(variant.rate_price, currency) })}
      </p>
      <Field
        label={t(`${F}.manual`, { currency: code })}
        term={t(`${F}.manualTerm`)}
        htmlFor={id}
        hint={t(`${F}.manualHint`)}
        error={invalid ? t(`${F}.invalid`) : undefined}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={id}
            inputMode="decimal"
            className="w-36"
            value={typed}
            placeholder={variant.rate_price === null ? "" : typedOf(variant.rate_price)}
            aria-invalid={invalid}
            onChange={(event) => {
              setTyped(event.target.value)
              setInvalid(false)
            }}
          />
          <Button
            type="button"
            size="sm"
            disabled={save.isPending || typed.trim() === "" || unchanged}
            onClick={onSave}
          >
            {save.isPending ? <Loader2 className="animate-spin" /> : null}
            {t(`${F}.save`)}
          </Button>
          {variant.manual !== null ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={save.isPending}
              onClick={() => {
                submit(null)
              }}
            >
              {t(`${F}.backToRate`)}
            </Button>
          ) : null}
        </div>
      </Field>
    </div>
  )
}

/**
 * A product's prices abroad (docs/24 D2-1): each variant's price from
 * the day's rate, and a price set by hand that overrides it (Shopify's
 * fixed price over its percentage). Shown while the shop sells abroad,
 * or while a hand-set price is still stored; nothing otherwise.
 */
export function ForeignPriceCard({ productId }: { productId: string }) {
  const { t } = useTranslation()
  const prices = useQuery(foreignPricesQuery(productId))
  const data = prices.data
  if (!data || !foreignPricesShown(data)) {
    return null
  }
  const code = data.currency_code.toUpperCase()
  return (
    <SectionCard
      title={t(`${F}.title`)}
      description={
        data.rate_date
          ? t(`${F}.hint`, { currency: code, date: formatDate(new Date(data.rate_date)) })
          : t(`${F}.hintNoRate`, { currency: code })
      }
    >
      <div className="flex flex-col gap-5">
        {data.variants.map((variant) => (
          <VariantRow
            key={variant.id}
            productId={productId}
            variant={variant}
            currency={data.currency_code}
            named={data.variants.length > 1}
          />
        ))}
      </div>
    </SectionCard>
  )
}
