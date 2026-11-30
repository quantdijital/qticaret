import { zodResolver } from "@hookform/resolvers/zod"
import { useQuery } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"
import { Controller, useForm, useWatch } from "react-hook-form"
import type { Control } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { FULL_RESET, beginSave } from "@qticaret/admin-ui/lib/forms"
import { useFeatureState } from "@/features/settings/api/features"
import { sectionQuery, useSaveSection } from "@/features/settings/api/sections"
import {
  CARD_PROVIDERS,
  INTERNATIONAL_CURRENCIES,
  INTERNATIONAL_READY_FLAG,
  PRICE_ROUNDINGS,
  RATE_TYPES,
  internationalPayloadOf,
  internationalSchema,
  internationalValuesOf as valuesOf,
} from "@/features/settings/international"
import type {
  InternationalSettings,
  InternationalValues as Values,
} from "@/features/settings/international"
import { errorText } from "@/lib/errors"

const I = "settings.payments.international"

type Choice = "currency" | "card_provider" | "rate_type" | "rounding"

/** One closed list as a select, its options' words under `${I}.<name>s.<value>`. */
function ChoiceField({
  control,
  name,
  options,
  term,
}: {
  control: Control<Values>
  name: Choice
  options: readonly string[]
  term: string
}) {
  const { t } = useTranslation()
  const id = `international-${name}`
  return (
    <Field label={t(`${I}.${name}`)} term={term} htmlFor={id} hint={t(`${I}.${name}Hint`)}>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger id={id} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option} value={option}>
                  {t(`${I}.${name}s.${option}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
    </Field>
  )
}

function Form({ saved, ready }: { saved: InternationalSettings; ready: boolean }) {
  const { t } = useTranslation()
  const save = useSaveSection<InternationalSettings>("international")
  const values = valuesOf(saved)
  const form = useForm<Values>({
    resolver: zodResolver(internationalSchema),
    values,
    resetOptions: { keepDirtyValues: true },
  })
  const [selling, allCountries, etgb] = useWatch({
    control: form.control,
    name: ["international_sales", "allCountries", "etgb_limit_warning"],
  })
  const { errors, isDirty } = form.formState
  const submit = form.handleSubmit((next) => {
    const settle = beginSave(form)
    save.mutate(internationalPayloadOf(next, ready), {
      onSuccess: (result) => {
        settle(valuesOf(result.values))
        toast.success(t("settings.saved"))
      },
      onError: (failure) => toast.error(errorText(t, failure)),
    })
  })
  const said = (message: string | undefined) => (message ? t(message) : undefined)
  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <label htmlFor="international-sales" className="text-sm font-medium">
            {t(`${I}.sales`)}
          </label>
          <span id="international-sales-hint" className="text-[13px] text-muted-foreground">
            {t(ready ? `${I}.salesHint` : `${I}.notReady`)}
          </span>
        </div>
        <Switch
          id="international-sales"
          aria-describedby="international-sales-hint"
          checked={ready && selling}
          disabled={!ready}
          onCheckedChange={(next) => {
            form.setValue("international_sales", next, { shouldDirty: true })
          }}
        />
      </div>
      <div className="grid gap-5 border-t pt-4 sm:grid-cols-2">
        <ChoiceField
          control={form.control}
          name="currency"
          options={INTERNATIONAL_CURRENCIES}
          term="currency"
        />
        <ChoiceField
          control={form.control}
          name="card_provider"
          options={CARD_PROVIDERS}
          term="provider"
        />
        <ChoiceField control={form.control} name="rate_type" options={RATE_TYPES} term="TCMB" />
        <Field
          label={t(`${I}.margin`)}
          term="margin %"
          htmlFor="international-margin"
          hint={t(`${I}.marginHint`)}
          error={said(errors.margin_percent?.message)}
        >
          <Input
            id="international-margin"
            inputMode="decimal"
            placeholder={t(`${I}.marginExample`)}
            {...form.register("margin_percent")}
          />
        </Field>
        <ChoiceField
          control={form.control}
          name="rounding"
          options={PRICE_ROUNDINGS}
          term="rounding"
        />
      </div>
      <div className="flex flex-col gap-3 border-t pt-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-0.5">
            <label htmlFor="international-all-countries" className="text-sm font-medium">
              {t(`${I}.allCountries`)}
            </label>
            <span id="international-all-hint" className="text-[13px] text-muted-foreground">
              {t(`${I}.allCountriesHint`)}
            </span>
          </div>
          <Switch
            id="international-all-countries"
            aria-describedby="international-all-hint"
            checked={allCountries}
            onCheckedChange={(next) => {
              form.setValue("allCountries", next, { shouldDirty: true })
            }}
          />
        </div>
        {allCountries ? null : (
          <Field
            label={t(`${I}.countries`)}
            term="ISO 3166"
            htmlFor="international-countries"
            hint={t(`${I}.countriesHint`)}
            error={said(errors.countries?.message)}
          >
            <Input
              id="international-countries"
              placeholder="DE, US, GB"
              {...form.register("countries")}
            />
          </Field>
        )}
      </div>
      <div className="flex items-start justify-between gap-4 border-t pt-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <label htmlFor="international-etgb" className="text-sm font-medium">
            {t(`${I}.etgbWarning`)}
          </label>
          <span id="international-etgb-hint" className="text-[13px] text-muted-foreground">
            {t(`${I}.etgbWarningHint`)}
          </span>
        </div>
        <Switch
          id="international-etgb"
          aria-describedby="international-etgb-hint"
          checked={etgb}
          onCheckedChange={(next) => {
            form.setValue("etgb_limit_warning", next, { shouldDirty: true })
          }}
        />
      </div>
      <div
        className={isDirty || save.isPending ? "flex justify-end gap-2 border-t pt-4" : "hidden"}
      >
        <Button
          type="button"
          variant="cancel"
          size="sm"
          disabled={save.isPending}
          onClick={() => {
            form.reset(values, FULL_RESET)
          }}
        >
          {t("common.cancel")}
        </Button>
        <Button type="submit" size="sm" disabled={save.isPending}>
          {save.isPending ? <Loader2 className="animate-spin" /> : null}
          {t("common.save")}
        </Button>
      </div>
    </form>
  )
}

/**
 * Settings › Ödemeler › Yurt dışı: "Yurt dışı satış" (docs/24 D1-5). The
 * `/en` market sells in a foreign currency at the TCMB rate with the
 * shop's margin and rounding, to the countries named, through one card
 * provider. The switch stays off and says why until the platform has
 * acknowledged the legal preconditions (`sales.international_ready`).
 */
export function InternationalSalesCard() {
  const { t } = useTranslation()
  const section = useQuery(sectionQuery<InternationalSettings>("international"))
  const ready = useFeatureState(INTERNATIONAL_READY_FLAG)
  return (
    <SectionCard title={t(`${I}.title`)} description={t(`${I}.description`)}>
      {section.data && ready !== undefined ? (
        <Form saved={section.data.values} ready={ready} />
      ) : (
        <Skeleton className="h-64 rounded-lg" />
      )}
    </SectionCard>
  )
}
