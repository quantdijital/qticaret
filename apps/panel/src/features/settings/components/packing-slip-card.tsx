import { zodResolver } from "@hookform/resolvers/zod"
import { Controller, useForm, useWatch } from "react-hook-form"
import type { Control } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { FULL_RESET, beginSave } from "@qticaret/admin-ui/lib/forms"
import { CardForm } from "@qticaret/admin-ui/patterns/card-form"
import type { CollapseOptions } from "@qticaret/admin-ui/patterns/collapsible-section"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { PACKING_SLIP_DEFAULTS, useSaveSection } from "@/features/settings/api/sections"
import type { ShippingSettings } from "@/features/settings/api/sections"
import { PackingSlipPreview } from "@/features/settings/components/packing-slip-preview"
import { SLIP_LIMITS, packingSlipSchema } from "@/features/settings/packing-slip-rules"
import type { PackingSlipValues } from "@/features/settings/packing-slip-rules"
import { errorText } from "@/lib/errors"

const S = "settings.shipping.slip"

type SwitchName = "prices" | "sku" | "images" | "customer_note" | "barcode" | "return_info"
type TextName = "thanks_tr" | "thanks_en" | "coupon" | "return_path"

const valuesOf = (saved: ShippingSettings): PackingSlipValues => ({
  prices: saved.packing_slip_prices,
  ...PACKING_SLIP_DEFAULTS,
  ...saved.packing_slip,
})

/** A setting turned on or off: its name and a line on what it does. */
function SwitchRow({
  control,
  name,
  label,
  hint,
}: {
  control: Control<PackingSlipValues>
  name: SwitchName
  label: string
  hint: string
}) {
  const id = `packing-slip-${name.replace("_", "-")}`
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <span id={`${id}-hint`} className="text-[13px] text-muted-foreground">
          {hint}
        </span>
      </div>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <Switch
            id={id}
            aria-describedby={`${id}-hint`}
            checked={field.value}
            onCheckedChange={field.onChange}
          />
        )}
      />
    </div>
  )
}

/**
 * Settings > Shipping > "Paket fişi": what the slip in the box prints
 * beside its fixed parts, with the slip of a sample order drawn as the
 * settings are typed. Each is off (or empty) by default but the SKU
 * column and the shopper's note, which the slip always printed.
 */
export function PackingSlipCard({
  saved,
  collapse,
}: {
  saved: ShippingSettings
  collapse?: CollapseOptions | undefined
}) {
  const { t } = useTranslation()
  const save = useSaveSection<ShippingSettings>("shipping")
  const values = valuesOf(saved)
  const form = useForm<PackingSlipValues>({
    resolver: zodResolver(packingSlipSchema),
    values,
    resetOptions: { keepDirtyValues: true },
  })
  const watched = useWatch({ control: form.control }) as PackingSlipValues
  const { errors } = form.formState
  const errorOf = (name: TextName) => {
    const message = errors[name]?.message
    return message ? t(message, { max: SLIP_LIMITS[name] }) : undefined
  }
  const submit = form.handleSubmit((next) => {
    const settle = beginSave(form)
    const { prices, ...slip } = next
    save.mutate(
      {
        packing_slip_prices: prices,
        packing_slip: {
          ...slip,
          thanks_tr: slip.thanks_tr.trim(),
          thanks_en: slip.thanks_en.trim(),
          coupon: slip.coupon.trim(),
          return_path: slip.return_path.trim(),
        },
      },
      {
        onSuccess: (result) => {
          settle(valuesOf(result.values))
          toast.success(t("settings.saved"))
        },
        onError: (failure) => toast.error(errorText(t, failure)),
      }
    )
  })
  const text = (name: TextName, label: string, max: number) => (
    <Field
      label={t(`${S}.${label}`)}
      htmlFor={`packing-slip-${name.replace("_", "-")}`}
      hint={t(`${S}.${label}Hint`)}
      error={errorOf(name)}
    >
      <Input
        id={`packing-slip-${name.replace("_", "-")}`}
        maxLength={max}
        placeholder={t(`${S}.${label}Placeholder`)}
        aria-invalid={errors[name] ? true : undefined}
        {...form.register(name)}
      />
    </Field>
  )
  const row = (name: SwitchName, label: string) => (
    <SwitchRow
      control={form.control}
      name={name}
      label={t(`${S}.${label}`)}
      hint={t(`${S}.${label}Hint`)}
    />
  )
  const { prices, ...settings } = { ...values, ...watched }
  return (
    <CardForm
      title={t(`${S}.title`)}
      collapse={collapse}
      description={t(`${S}.description`)}
      dirty={form.formState.isDirty}
      saving={save.isPending}
      onSubmit={() => void submit()}
      onReset={() => {
        form.reset(values, FULL_RESET)
      }}
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
        <div className="flex flex-col gap-5">
          <h3 className="text-sm font-semibold text-muted-foreground">{t(`${S}.contents`)}</h3>
          {row("prices", "prices")}
          {row("sku", "sku")}
          {row("images", "images")}
          {row("customer_note", "customerNote")}
          {row("barcode", "barcode")}
          <h3 className="border-t pt-4 text-sm font-semibold text-muted-foreground">
            {t(`${S}.message`)}
          </h3>
          {text("thanks_tr", "thanksTr", SLIP_LIMITS.thanks_tr)}
          {text("thanks_en", "thanksEn", SLIP_LIMITS.thanks_en)}
          {text("coupon", "coupon", SLIP_LIMITS.coupon)}
          <div className="flex flex-col gap-4 border-t pt-4">
            {row("return_info", "returns")}
            {settings.return_info
              ? text("return_path", "returnPath", SLIP_LIMITS.return_path)
              : null}
          </div>
        </div>
        <PackingSlipPreview settings={settings} prices={prices} />
      </div>
    </CardForm>
  )
}
