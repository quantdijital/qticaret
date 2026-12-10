import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { HiddenHint, InfoTip } from "@qticaret/admin-ui/patterns/info-tip"
import { NumberField } from "@qticaret/admin-ui/patterns/number-field"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { AI_CREDITS_KEY, aiCreditsQuery, mayReadCredits } from "@/features/ai/api/credits"
import { useStaff } from "@/features/auth/api/staff"
import { sectionQuery, useSaveSection } from "@/features/settings/api/sections"
import { errorText } from "@/lib/errors"

const A = "ai.credits.alert"

/** The `ai_credits` settings section: the warning on, and the owner's own line (null: automatic). */
export interface AiCreditsAlertSettings {
  low_alert: boolean
  low_threshold: number | null
}

/**
 * "Kredi azalınca haber ver" on Settings > Yapay zekâ, in one line while
 * the platform's credits are in use: on by default; the line it warns at
 * is the larger of 20% of the month's grant and 50, or the owner's own
 * number (cleared, automatic again). Owner and admin write it, as any
 * settings section.
 */
export function AiCreditsAlertSetting() {
  const { t } = useTranslation()
  const client = useQueryClient()
  const role = useStaff()?.role
  const wallet = useQuery({ ...aiCreditsQuery(), enabled: mayReadCredits(role) }).data
  const settings = useQuery({
    ...sectionQuery<AiCreditsAlertSettings>("ai_credits"),
    enabled: mayReadCredits(role),
  }).data?.values
  const save = useSaveSection<AiCreditsAlertSettings>("ai_credits")
  const [draft, setDraft] = useState<string | null>(null)
  const hintId = useId()
  if (!mayReadCredits(role) || !wallet?.available || !settings) {
    return null
  }
  const title = t(`${A}.title`)
  const stored = settings.low_threshold === null ? "" : String(settings.low_threshold)
  const shown = draft ?? stored
  const store = (values: Partial<AiCreditsAlertSettings>) => {
    save.mutate(values, {
      onSuccess: () => {
        setDraft(null)
        // The wallet's level follows the new line
        void client.invalidateQueries({ queryKey: AI_CREDITS_KEY })
        toast.success(t(`${A}.saved`))
      },
      onError: (failure) => {
        toast.error(errorText(t, failure))
      },
    })
  }
  const parsed = shown.trim() === "" ? null : Number(shown.replace(/\./g, ""))
  const valid = parsed === null || (Number.isInteger(parsed) && parsed >= 1)
  return (
    <section className="flex flex-col gap-3 rounded-lg border bg-card px-5 py-3 text-card-foreground shadow-card">
      <div className="flex min-h-8 items-center gap-4">
        <h2 className="flex flex-1 items-center gap-1.5 text-[15px] leading-6 font-semibold">
          {title}
          <InfoTip name={title} hintId={hintId} hint={t(`${A}.hint`)} />
        </h2>
        <HiddenHint id={hintId}>{t(`${A}.hint`)}</HiddenHint>
        <Switch
          aria-label={title}
          aria-describedby={hintId}
          checked={settings.low_alert}
          disabled={save.isPending}
          onCheckedChange={(next) => {
            store({ low_alert: next })
          }}
        />
      </div>
      {settings.low_alert ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (valid && shown !== stored) {
              store({ low_threshold: parsed })
            }
          }}
        >
          <label className="flex flex-col gap-1.5 text-[13px] font-medium">
            {t(`${A}.threshold`)}
            <NumberField
              className="w-40"
              size="compact"
              suffix={t(`${A}.unit`)}
              min={1}
              value={shown}
              placeholder={
                wallet.alert ? t(`${A}.auto`, { value: formatCount(wallet.alert.threshold) }) : ""
              }
              onChange={(event) => {
                setDraft(event.target.value)
              }}
            />
          </label>
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={!valid || shown === stored || save.isPending}
          >
            {t("common.save")}
          </Button>
          <p className="basis-full text-xs text-muted-foreground">{t(`${A}.thresholdHint`)}</p>
        </form>
      ) : null}
    </section>
  )
}
