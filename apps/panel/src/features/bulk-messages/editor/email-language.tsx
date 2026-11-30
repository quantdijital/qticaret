import { Languages, Loader2 } from "lucide-react"
import { Controller, useWatch } from "react-hook-form"
import type { UseFormReturn } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import type { StorefrontExtraLocale } from "@qticaret/types/locale"
import { Button } from "@qticaret/admin-ui/ui/button"
import { RadioGroup, RadioGroupItem } from "@qticaret/admin-ui/ui/radio-group"
import { ToggleGroup, ToggleGroupItem } from "@qticaret/admin-ui/ui/toggle-group"
import { useTranslateBulkMessage } from "@/features/bulk-messages/api/bulk-messages"
import { EMPTY_DOC, UNTRANSLATED, isEmptyBody } from "@/features/bulk-messages/form"
import type { CampaignLocale, EditorValues } from "@/features/bulk-messages/form"
import { errorText } from "@/lib/errors"

const L = "bulkMessages.language"

const orNull = (text: string) => (text.trim() === "" ? null : text.trim())

/** "Türkçe | English" over the e-mail, as the other translation tabs (docs/24 E3). */
function LanguageSwitch({
  locales,
  value,
  onChange,
}: {
  locales: readonly StorefrontExtraLocale[]
  value: CampaignLocale
  onChange: (locale: CampaignLocale) => void
}) {
  const { t } = useTranslation()
  return (
    <ToggleGroup
      type="single"
      size="sm"
      variant="outline"
      className="self-start"
      aria-label={t("translations.tabs.label")}
      value={value}
      onValueChange={(next) => {
        if (next) {
          onChange(next as CampaignLocale)
        }
      }}
    >
      {(["tr", ...locales] as const).map((code) => (
        <ToggleGroupItem
          key={code}
          value={code}
          className="px-3 text-xs data-[state=on]:bg-accent data-[state=on]:text-accent-foreground"
        >
          {t(`translations.tabs.${code}`)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/**
 * "Yapay zekâyla çevir" (docs/27 M3): the Turkish as typed goes to the
 * platform's translation task; the English comes back into its fields, an
 * unsaved change a person reads and saves (K14: the AI never sends).
 */
function TranslateButton({
  form,
  campaignId,
}: {
  form: UseFormReturn<EditorValues>
  campaignId: string
}) {
  const { t } = useTranslation()
  const translate = useTranslateBulkMessage(campaignId)
  const [subject, preheader, body] = useWatch({
    control: form.control,
    name: ["subject", "preheader", "body"],
  })
  const empty = subject.trim() === "" && isEmptyBody(body)
  const set = (name: "subject" | "preheader" | "body", value: unknown) => {
    form.setValue(`translations.en.${name}`, value as never, {
      shouldDirty: true,
      shouldValidate: true,
    })
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={empty || translate.isPending}
      title={empty ? t(`${L}.translateEmpty`) : undefined}
      onClick={() => {
        translate.mutate(
          {
            locale: "en",
            subject: orNull(subject),
            preheader: orNull(preheader),
            body: isEmptyBody(body) ? null : body,
          },
          {
            onSuccess: (draft) => {
              if (draft.status !== "drafted" || !draft.translation) {
                toast.error(
                  t(`${L}.translate_${draft.status === "refused" ? "refused" : "failed"}`)
                )
                return
              }
              set("subject", draft.translation.subject ?? "")
              set("preheader", draft.translation.preheader ?? "")
              set("body", draft.translation.body ?? EMPTY_DOC)
              toast.success(t(`${L}.translated`))
            },
            onError: (failure) => {
              toast.error(errorText(t, failure))
            },
          }
        )
      }}
    >
      {translate.isPending ? <Loader2 className="animate-spin" /> : <Languages />}
      {t(`${L}.translate`)}
    </Button>
  )
}

/**
 * The message's languages (docs/27 M3), only when the shop turned a
 * storefront language on: which one is being written, the English e-mail
 * drafted by AI, and what a recipient whose language the campaign lacks
 * gets. A text has the same switch and rule; its English is written by hand.
 */
export function EmailLanguage({
  form,
  locales,
  locale,
  onLocale,
  campaignId,
  channel = "email",
}: {
  form: UseFormReturn<EditorValues>
  locales: readonly StorefrontExtraLocale[]
  locale: CampaignLocale
  onLocale: (locale: CampaignLocale) => void
  /** The campaign the translation is asked for; none: no "Yapay zekâyla çevir". */
  campaignId: string | null
  channel?: "email" | "sms"
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-3 rounded-md border p-3" data-slot="email-language">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <LanguageSwitch locales={locales} value={locale} onChange={onLocale} />
        {locale === "en" && campaignId && channel === "email" ? (
          <TranslateButton form={form} campaignId={campaignId} />
        ) : null}
      </div>
      {locale === "en" ? (
        <p className="text-xs text-muted-foreground">
          {t(channel === "sms" ? `${L}.smsEnglishHint` : `${L}.englishHint`)}
        </p>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <span id="bulk-untranslated-label" className="text-sm font-medium">
          {t(`${L}.untranslated`)}
        </span>
        <Controller
          control={form.control}
          name="untranslated"
          render={({ field }) => (
            <RadioGroup
              value={field.value}
              onValueChange={field.onChange}
              aria-labelledby="bulk-untranslated-label"
              className="grid gap-2 md:grid-cols-2"
            >
              {UNTRANSLATED.map((option) => (
                <label
                  key={option}
                  className="flex min-w-0 cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent"
                >
                  <RadioGroupItem value={option} className="mt-0.5" />
                  <span className="flex flex-col gap-0.5">
                    <span>{t(`${L}.policy.${option}`)}</span>
                    <span className="text-xs text-muted-foreground">
                      {t(`${L}.policy.${option}Hint`)}
                    </span>
                  </span>
                </label>
              ))}
            </RadioGroup>
          )}
        />
      </div>
    </div>
  )
}
