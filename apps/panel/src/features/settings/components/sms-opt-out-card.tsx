import { useQuery } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { sectionQuery, useSaveSection } from "@/features/settings/api/sections"
import type { MarketingSettings } from "@/features/settings/api/sections"
import { useExtraLocales } from "@/features/translations/locales"
import { errorText } from "@/lib/errors"

const O = "settings.sms.optOut"
const MAX = 80

const orNull = (text: string) => (text.trim() === "" ? null : text.trim())

const numbersIn = (text: string): string[] => text.match(/\d{4,}/g) ?? []

/**
 * The Turkish line's numbers (four digits or more) the English one leaves
 * out; the backend refuses such a line (`platform_settings.opt_out_number_mismatch`).
 */
function missingOptOutNumbers(turkish: string, english: string): string[] {
  if (turkish.trim() === "" || english.trim() === "") {
    return []
  }
  const theirs = numbersIn(english)
  return numbersIn(turkish).filter((number) => !theirs.includes(number))
}

/**
 * Settings > Messages > SMS: how a person refuses commercial texts (the
 * İYS opt-out line), added after the shop's name to every bulk SMS
 * (adr/0050 §4). Without it no SMS campaign starts. Kept in the marketing
 * settings; empty clears it. With English on the storefront, the same line
 * in English for English texts (docs/27 M3); empty, they carry the Turkish.
 */
export function SmsOptOutCard() {
  const { t } = useTranslation()
  const section = useQuery(sectionQuery<MarketingSettings>("marketing"))
  const save = useSaveSection<MarketingSettings>("marketing")
  const english = useExtraLocales().includes("en")
  const stored = section.data?.values.sms_opt_out_text ?? ""
  const storedEn = section.data?.values.sms_opt_out_translations?.en ?? ""
  const [draft, setDraft] = useState<string | null>(null)
  const [draftEn, setDraftEn] = useState<string | null>(null)
  const text = draft ?? stored
  const textEn = draftEn ?? storedEn
  const changed = (draft !== null && draft !== stored) || (draftEn !== null && draftEn !== storedEn)
  const missing = english ? missingOptOutNumbers(text, textEn) : []
  return (
    <SectionCard title={t(`${O}.title`)} description={t(`${O}.description`)}>
      {section.data ? (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            save.mutate(
              {
                sms_opt_out_text: orNull(text),
                ...(draftEn !== null ? { sms_opt_out_translations: { en: orNull(textEn) } } : {}),
              },
              {
                onSuccess: () => {
                  setDraft(null)
                  setDraftEn(null)
                  toast.success(t(`${O}.saved`))
                },
                onError: (failure) => toast.error(errorText(t, failure)),
              }
            )
          }}
        >
          <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-2">
            <label htmlFor="sms-opt-out" className="text-sm font-medium">
              {t(`${O}.label`)}
            </label>
            <Input
              id="sms-opt-out"
              value={text}
              maxLength={MAX}
              placeholder={t(`${O}.placeholder`)}
              aria-describedby="sms-opt-out-hint"
              onChange={(event) => {
                setDraft(event.target.value)
              }}
            />
          </div>
          {english ? (
            <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-2">
              <label htmlFor="sms-opt-out-en" className="text-sm font-medium">
                {t(`${O}.labelEn`)}
              </label>
              <Input
                id="sms-opt-out-en"
                lang="en"
                value={textEn}
                maxLength={MAX}
                placeholder={t(`${O}.placeholderEn`)}
                aria-describedby={
                  missing.length > 0 ? "sms-opt-out-en-error sms-opt-out-hint" : "sms-opt-out-hint"
                }
                aria-invalid={missing.length > 0 || undefined}
                onChange={(event) => {
                  setDraftEn(event.target.value)
                }}
              />
            </div>
          ) : null}
          <Button type="submit" disabled={!changed || missing.length > 0 || save.isPending}>
            {save.isPending ? <Loader2 className="animate-spin" /> : null}
            {t("common.save")}
          </Button>
          {missing.length > 0 ? (
            <p
              id="sms-opt-out-en-error"
              role="alert"
              className="w-full text-xs font-medium text-destructive-text"
            >
              {t(`${O}.numberMismatch`, { numbers: missing.join(", ") })}
            </p>
          ) : null}
          <p id="sms-opt-out-hint" className="w-full text-xs text-muted-foreground">
            {t(`${O}.hint`, { max: MAX })}
            {english ? ` ${t(`${O}.hintEn`)}` : null}
          </p>
        </form>
      ) : (
        <Skeleton className="h-16" />
      )}
    </SectionCard>
  )
}
