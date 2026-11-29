import { Controller, useForm, useWatch } from "react-hook-form"
import type { UseFormReturn } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { CardForm } from "@qticaret/admin-ui/patterns/card-form"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { useSaveSection } from "@/features/settings/api/sections"
import type { SeoSettings } from "@/features/settings/api/sections"
import {
  AUTO_X_DEFAULT as AUTO,
  STOREFRONT_EXTRA_LOCALES,
  languagePayloadOf,
  languageValuesOf as valuesOf,
} from "@/features/settings/storefront-languages"
import type { LanguageValues as Values } from "@/features/settings/storefront-languages"
import { errorText } from "@/lib/errors"
import { FULL_RESET, beginSave } from "@qticaret/admin-ui/lib/forms"

const L = "settings.seo.languages"

function SwitchRow({
  id,
  label,
  hint,
  checked,
  onChange,
  disabled = false,
}: {
  id: string
  label: string
  hint: string
  checked: boolean
  onChange?: (next: boolean) => void
  disabled?: boolean
}) {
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
      <Switch
        id={id}
        aria-describedby={`${id}-hint`}
        checked={checked}
        disabled={disabled}
        {...(onChange ? { onCheckedChange: onChange } : {})}
      />
    </div>
  )
}

function LocaleSwitches({ form }: { form: UseFormReturn<Values> }) {
  const { t } = useTranslation()
  const locales = useWatch({ control: form.control, name: "locales" })
  return (
    <div className="flex flex-col gap-4">
      {/* The main language is always served at today's addresses */}
      <SwitchRow
        id="seo-language-tr"
        label={t(`${L}.main`)}
        hint={t(`${L}.mainHint`)}
        checked
        disabled
      />
      {STOREFRONT_EXTRA_LOCALES.map((locale) => (
        <SwitchRow
          key={locale}
          id={`seo-language-${locale}`}
          label={t(`${L}.locale.${locale}`)}
          hint={t(`${L}.localeHint`)}
          checked={locales[locale]}
          onChange={(next) => {
            form.setValue(`locales.${locale}`, next, { shouldDirty: true })
          }}
        />
      ))}
    </div>
  )
}

/**
 * Settings › SEO › Adresler: the storefront's languages (docs/24 B-6).
 * Turkish is always on; each other language is a switch, off by default,
 * whose pages stay `noindex` until its content is translated (phase C);
 * the x-default target and the language band (on by default).
 */
export function StorefrontLanguagesCard({ saved }: { saved: SeoSettings }) {
  const { t } = useTranslation()
  const save = useSaveSection<SeoSettings>("seo")
  const values = valuesOf(saved)
  const form = useForm<Values>({ values, resetOptions: { keepDirtyValues: true } })
  const [locales, banner] = useWatch({ control: form.control, name: ["locales", "banner"] })
  const enabled = STOREFRONT_EXTRA_LOCALES.filter((locale) => locales[locale])
  const submit = form.handleSubmit((next) => {
    const settle = beginSave(form)
    save.mutate(languagePayloadOf(next), {
      onSuccess: (result) => {
        settle(valuesOf(result.values))
        toast.success(t("settings.saved"))
      },
      onError: (failure) => toast.error(errorText(t, failure)),
    })
  })
  return (
    <CardForm
      title={t(`${L}.title`)}
      description={t(`${L}.hint`)}
      dirty={form.formState.isDirty}
      saving={save.isPending}
      onSubmit={() => void submit()}
      onReset={() => {
        form.reset(values, FULL_RESET)
      }}
    >
      <LocaleSwitches form={form} />
      <Field
        label={t(`${L}.xDefault`)}
        term="x-default"
        htmlFor="seo-language-x-default"
        hint={t(`${L}.xDefaultHint`)}
      >
        <Controller
          control={form.control}
          name="xDefault"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="seo-language-x-default" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AUTO}>{t(`${L}.auto`)}</SelectItem>
                <SelectItem value="tr">{t(`${L}.name.tr`)}</SelectItem>
                {enabled.map((locale) => (
                  <SelectItem key={locale} value={locale}>
                    {t(`${L}.name.${locale}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </Field>
      <SwitchRow
        id="seo-language-banner"
        label={t(`${L}.banner`)}
        hint={t(`${L}.bannerHint`)}
        checked={banner}
        onChange={(next) => {
          form.setValue("banner", next, { shouldDirty: true })
        }}
      />
    </CardForm>
  )
}
