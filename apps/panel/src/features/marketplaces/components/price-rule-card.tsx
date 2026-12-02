import { zodResolver } from "@hookform/resolvers/zod"
import { useQuery } from "@tanstack/react-query"
import { Controller, useForm, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { LeaveGuard } from "@qticaret/admin-ui/patterns/leave-guard"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { listingSettingsQuery, useSaveListingSettings } from "@/features/marketplaces/listings-api"
import type { ListingSettings } from "@/features/marketplaces/listings-api"
import {
  PRICE_ROUNDINGS,
  formatLira,
  previewPrice,
  priceRuleBody,
  priceRuleSchema,
  priceRuleValues,
} from "@/features/marketplaces/price-rule"
import type { PriceRuleValues } from "@/features/marketplaces/price-rule"
import { errorText } from "@/lib/errors"

const P = "marketplaces.priceRule"
/** The preview's sample price: 120 ₺. */
const SAMPLE = 12_000

/**
 * The channel's price rule and stock buffer (T-P4, pazaryeri-standardi.md
 * §3): what is added to our price on this marketplace, how it is rounded,
 * how many units are held back. Saved with the listing settings; only these
 * fields are sent, the VAT rate and carrier stay.
 */
export function PriceRuleCard({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const settings = useQuery(listingSettingsQuery(channel))
  return (
    <SectionCard title={t(`${P}.title`)} description={t(`${P}.description`)}>
      {settings.isError ? (
        <ErrorState text={errorText(t, settings.error)} onRetry={() => void settings.refetch()} />
      ) : !settings.data ? (
        <LoadingRows rows={2} />
      ) : (
        <RuleForm key={JSON.stringify(settings.data)} channel={channel} settings={settings.data} />
      )}
    </SectionCard>
  )
}

function RuleForm({
  channel,
  settings,
}: {
  channel: MarketplaceChannel
  settings: ListingSettings
}) {
  const { t } = useTranslation()
  const save = useSaveListingSettings(channel)
  const form = useForm<PriceRuleValues>({
    resolver: zodResolver(priceRuleSchema),
    defaultValues: priceRuleValues(settings),
  })
  const { errors, isDirty } = form.formState
  const values = useWatch({ control: form.control }) as PriceRuleValues
  const preview = priceRuleSchema.safeParse(values).success ? previewPrice(SAMPLE, values) : null
  const id = `${channel}-price-rule`
  const fieldError = (key: keyof PriceRuleValues, hint: string) =>
    errors[key]?.message ? (
      <p className="text-[13px] text-destructive-text">{t(errors[key].message)}</p>
    ) : (
      <p className="text-[13px] text-muted-foreground">{t(hint)}</p>
    )
  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit((submitted) => {
          save.mutate(priceRuleBody(submitted), {
            onSuccess: () => toast.success(t(`${P}.saved`)),
            onError: (error) => toast.error(errorText(t, error)),
          })
        })()
      }}
    >
      <LeaveGuard when={isDirty && !save.isPending} />
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-percent`}>{t(`${P}.percent`)}</Label>
          <Input
            id={`${id}-percent`}
            inputMode="decimal"
            placeholder="12,5"
            aria-invalid={errors.price_percent ? true : undefined}
            {...form.register("price_percent")}
          />
          {fieldError("price_percent", `${P}.percentHint`)}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-fixed`}>{t(`${P}.fixed`)}</Label>
          <Input
            id={`${id}-fixed`}
            inputMode="decimal"
            placeholder="9,90"
            aria-invalid={errors.price_fixed ? true : undefined}
            {...form.register("price_fixed")}
          />
          {fieldError("price_fixed", `${P}.fixedHint`)}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-rounding`}>{t(`${P}.rounding`)}</Label>
          <Controller
            control={form.control}
            name="price_rounding"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id={`${id}-rounding`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRICE_ROUNDINGS.map((rounding) => (
                    <SelectItem key={rounding} value={rounding}>
                      {t(`${P}.roundings.${rounding}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          <p className="text-[13px] text-muted-foreground">{t(`${P}.roundingHint`)}</p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-buffer`}>{t(`${P}.buffer`)}</Label>
          <Input
            id={`${id}-buffer`}
            inputMode="numeric"
            placeholder="2"
            aria-invalid={errors.stock_buffer ? true : undefined}
            {...form.register("stock_buffer")}
          />
          {fieldError("stock_buffer", `${P}.bufferHint`)}
        </div>
      </div>
      <p className="text-sm" aria-live="polite">
        {preview === null
          ? t(`${P}.previewNone`)
          : t(`${P}.preview`, { from: formatLira(SAMPLE), to: formatLira(preview) })}
      </p>
      <p className="text-[13px] text-muted-foreground">{t(`${P}.referenceHint`)}</p>
      <div className="flex justify-end gap-2">
        {isDirty ? (
          <Button
            type="button"
            variant="cancel"
            disabled={save.isPending}
            onClick={() => {
              form.reset()
            }}
          >
            {t("common.cancel")}
          </Button>
        ) : null}
        <Button type="submit" disabled={!isDirty || save.isPending}>
          {t("common.save")}
        </Button>
      </div>
    </form>
  )
}
