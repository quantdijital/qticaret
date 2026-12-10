import { useQuery } from "@tanstack/react-query"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { RadioGroup, RadioGroupItem } from "@qticaret/admin-ui/ui/radio-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { listingPricesQuery, useSavePriceOverride } from "@/features/marketplaces/channel-api"
import type { ListingPrice, PriceOverride } from "@/features/marketplaces/channel-api"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { listingSettingsQuery } from "@/features/marketplaces/listings-api"
import type { ListingSettings } from "@/features/marketplaces/listings-api"
import {
  OVERRIDE_MODES,
  overrideBody,
  overrideError,
  overrideFormOf,
  overridePreview,
} from "@/features/marketplaces/price-override"
import type { OverrideForm } from "@/features/marketplaces/price-override"
import { PRICE_ROUNDINGS, formatLira } from "@/features/marketplaces/price-rule"
import type { PriceRounding } from "@/features/marketplaces/price-rule"
import { errorText } from "@/lib/errors"

const P = "marketplaces.priceOverride"

const hasOwnPrice = (override: PriceOverride | null) =>
  override !== null &&
  (override.sale_price !== undefined ||
    override.price_percent !== undefined ||
    override.price_fixed !== undefined ||
    override.price_rounding !== undefined)

/**
 * The Products tab's price window (T-P4): a listed product's variant, our
 * price, the price sent now (the server's), and the choice: the channel's
 * rule, one of its own, or a sale price by hand, with a preview. Only the
 * choice is sent; the stock run sends the price within minutes.
 */
export function PriceOverrideDialog({
  channel,
  product,
  onClose,
}: {
  channel: MarketplaceChannel
  product: { id: string; title: string } | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const listings = useQuery({
    ...listingPricesQuery(channel, product?.id ?? ""),
    enabled: product !== null,
  })
  const settings = useQuery(listingSettingsQuery(channel))
  const save = useSavePriceOverride(channel)
  const [variantId, setVariantId] = useState<string | null>(null)
  const [edited, setEdited] = useState<OverrideForm | null>(null)
  const rows = listings.data ?? []
  const listing = rows.find((row) => row.variant_id === variantId) ?? rows[0]
  const initial =
    listing && settings.data ? overrideFormOf(listing.price_override, settings.data) : null
  const form = edited ?? initial
  const error = form ? overrideError(form) : null
  const dirty = edited !== null && JSON.stringify(edited) !== JSON.stringify(initial)

  const send = (body: PriceOverride | null) => {
    if (!listing) return
    save.mutate(
      { variantId: listing.variant_id, price_override: body },
      {
        onSuccess: () => {
          toast.success(t(`${P}.saved`))
          setEdited(null)
          onClose()
        },
        onError: (failure) => toast.error(errorText(t, failure)),
      }
    )
  }

  const failed = listings.error ?? settings.error
  return (
    <FormDialog
      open={product !== null}
      onOpenChange={(open) => {
        if (!open) {
          setEdited(null)
          setVariantId(null)
          onClose()
        }
      }}
      title={t(`${P}.title`)}
      description={product?.title}
      dirty={dirty}
      saving={save.isPending}
      canSubmit={form !== null && error === null}
      onSubmit={() => {
        if (form && listing) send(overrideBody(form, listing.price_override))
      }}
      footerStart={
        listing && hasOwnPrice(listing.price_override) ? (
          <Button
            type="button"
            variant="ghost"
            disabled={save.isPending}
            onClick={() => {
              if (form) send(overrideBody({ ...form, mode: "channel" }, listing.price_override))
            }}
          >
            {t(`${P}.remove`)}
          </Button>
        ) : null
      }
    >
      {failed ? (
        <ErrorState text={errorText(t, failed)} onRetry={() => void listings.refetch()} />
      ) : !listings.data || !settings.data ? (
        <LoadingRows rows={3} />
      ) : !listing || !form ? (
        <p className="text-sm text-muted-foreground">{t(`${P}.none`)}</p>
      ) : (
        <OverrideFields
          rows={rows}
          listing={listing}
          form={form}
          settings={settings.data}
          error={error}
          onVariant={(id) => {
            setVariantId(id)
            setEdited(null)
          }}
          onChange={setEdited}
        />
      )}
    </FormDialog>
  )
}

function OverrideFields({
  rows,
  listing,
  form,
  settings,
  error,
  onVariant,
  onChange,
}: {
  rows: ListingPrice[]
  listing: ListingPrice
  form: OverrideForm
  settings: ListingSettings
  error: string | null
  onVariant: (id: string) => void
  onChange: (form: OverrideForm) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const preview = overridePreview(form, listing.base_price, settings)
  const price = (kurus: number | null) => (kurus === null ? "—" : formatLira(kurus))
  const set = (changes: Partial<OverrideForm>) => {
    onChange({ ...form, ...changes })
  }
  return (
    <div className="flex flex-col gap-4">
      {rows.length > 1 ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-variant`}>{t(`${P}.variant`)}</Label>
          <Select value={listing.variant_id} onValueChange={onVariant}>
            <SelectTrigger id={`${id}-variant`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {rows.map((row) => (
                <SelectItem key={row.variant_id} value={row.variant_id}>
                  {row.sku ? `${row.title} · ${row.sku}` : row.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <dt className="text-muted-foreground">{t(`${P}.ourPrice`)}</dt>
        <dd className="tabular text-right">{price(listing.base_price)}</dd>
        <dt className="text-muted-foreground">{t(`${P}.sentPrice`)}</dt>
        <dd className="tabular text-right">{price(listing.price)}</dd>
      </dl>
      {/* The marketplace's struck-through price the import kept, while it lasts (review D4) */}
      {typeof listing.marketplace_list_price === "number" &&
      typeof listing.marketplace_list_days_left === "number" ? (
        <p className="text-[13px] text-muted-foreground" data-testid="kept-list-price">
          {t(`${P}.keptListPrice`, {
            price: price(listing.marketplace_list_price),
            count: listing.marketplace_list_days_left,
          })}
        </p>
      ) : null}
      <RadioGroup
        aria-label={t(`${P}.modeLabel`)}
        value={form.mode}
        onValueChange={(next) => {
          set({ mode: OVERRIDE_MODES.find((mode) => mode === next) ?? "channel" })
        }}
        className="grid gap-2"
      >
        {OVERRIDE_MODES.map((mode) => (
          <label
            key={mode}
            className="flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 transition-colors has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent"
          >
            <RadioGroupItem value={mode} className="mt-0.5" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm font-medium">{t(`${P}.modes.${mode}`)}</span>
              <span className="text-xs text-muted-foreground">{t(`${P}.modeHints.${mode}`)}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
      {form.mode === "rule" ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-percent`}>{t("marketplaces.priceRule.percent")}</Label>
            <Input
              id={`${id}-percent`}
              placeholder="12,5"
              inputMode="decimal"
              value={form.percent}
              onChange={(event) => {
                set({ percent: event.target.value })
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-fixed`}>{t("marketplaces.priceRule.fixed")}</Label>
            <Input
              id={`${id}-fixed`}
              placeholder="9,90"
              inputMode="decimal"
              value={form.fixed}
              onChange={(event) => {
                set({ fixed: event.target.value })
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-rounding`}>{t("marketplaces.priceRule.rounding")}</Label>
            <Select
              value={form.rounding}
              onValueChange={(next) => {
                set({ rounding: next as PriceRounding })
              }}
            >
              <SelectTrigger id={`${id}-rounding`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRICE_ROUNDINGS.map((rounding) => (
                  <SelectItem key={rounding} value={rounding}>
                    {t(`marketplaces.priceRule.roundings.${rounding}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      ) : form.mode === "fixed" ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-sale`}>{t(`${P}.sale`)}</Label>
          <Input
            id={`${id}-sale`}
            inputMode="decimal"
            placeholder={t(`${P}.salePlaceholder`)}
            value={form.sale}
            onChange={(event) => {
              set({ sale: event.target.value })
            }}
          />
        </div>
      ) : null}
      {error ? (
        <p className="text-[13px] text-destructive-text">{t(error)}</p>
      ) : (
        <p className="text-[13px] text-muted-foreground">
          {preview === null
            ? t("marketplaces.priceRule.previewNone")
            : t(`${P}.preview`, { price: formatLira(preview) })}
        </p>
      )}
    </div>
  )
}
