import { zodResolver } from "@hookform/resolvers/zod"
import { useQuery } from "@tanstack/react-query"
import { Controller, useForm } from "react-hook-form"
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
import {
  listingSettingsBody,
  listingSettingsSchema,
  listingSettingsValues,
} from "@/features/marketplaces/listing-settings"
import type { ListingSettingsValues } from "@/features/marketplaces/listing-settings"
import {
  VAT_RATES,
  listingSettingsQuery,
  useSaveListingSettings,
} from "@/features/marketplaces/listings-api"
import type { ListingSettings } from "@/features/marketplaces/listings-api"
import { errorText } from "@/lib/errors"

const S = "marketplaces.listingSettings"

/**
 * What every listing of the channel takes (T-P3): the VAT rate sent when a
 * product's type has none the marketplace accepts, and the carrier's
 * number on the marketplace (required for a new listing).
 */
export function ListingSettingsCard({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const settings = useQuery(listingSettingsQuery(channel))
  return (
    <SectionCard title={t(`${S}.title`)} description={t(`${S}.description`)}>
      {settings.isError ? (
        <ErrorState text={errorText(t, settings.error)} onRetry={() => void settings.refetch()} />
      ) : !settings.data ? (
        <LoadingRows rows={2} />
      ) : (
        <SettingsForm
          key={JSON.stringify(settings.data)}
          channel={channel}
          settings={settings.data}
        />
      )}
    </SectionCard>
  )
}

function SettingsForm({
  channel,
  settings,
}: {
  channel: MarketplaceChannel
  settings: ListingSettings
}) {
  const { t } = useTranslation()
  const save = useSaveListingSettings(channel)
  const form = useForm<ListingSettingsValues>({
    resolver: zodResolver(listingSettingsSchema),
    defaultValues: listingSettingsValues(settings),
  })
  const { errors, isDirty } = form.formState
  const id = `${channel}-listing`
  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit((values) => {
          save.mutate(listingSettingsBody(values), {
            onSuccess: () => toast.success(t(`${S}.saved`)),
            onError: (error) => toast.error(errorText(t, error)),
          })
        })()
      }}
    >
      <LeaveGuard when={isDirty && !save.isPending} />
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-vat`}>{t(`${S}.vatRate`)}</Label>
          <Controller
            control={form.control}
            name="vat_rate"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id={`${id}-vat`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VAT_RATES.map((rate) => (
                    <SelectItem key={rate} value={String(rate)}>
                      {t(`${S}.vatOption`, { rate })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          <p className="text-[13px] text-muted-foreground">{t(`${S}.vatHint`)}</p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-cargo`}>{t(`${S}.cargo`)}</Label>
          <Input
            id={`${id}-cargo`}
            inputMode="numeric"
            placeholder={t(`${S}.cargoPlaceholder`)}
            aria-invalid={errors.cargo_company_id ? true : undefined}
            {...form.register("cargo_company_id")}
          />
          {errors.cargo_company_id?.message ? (
            <p className="text-[13px] text-destructive-text">
              {t(errors.cargo_company_id.message)}
            </p>
          ) : (
            <p className="text-[13px] text-muted-foreground">
              {t(`marketplaces.${channel}.cargoHint`)}
            </p>
          )}
        </div>
      </div>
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
