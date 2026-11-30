import { useQuery } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { sectionQuery, useSaveSection } from "@/features/settings/api/sections"
import type { MarketingSettings } from "@/features/settings/api/sections"
import { errorText } from "@/lib/errors"

const E = "emailMetrics.settings"

type TrackingSettings = Pick<MarketingSettings, "email_measure_enabled" | "email_person_tracking">

const SWITCHES = [
  { key: "email_measure_enabled", id: "email-measure", label: "measure" },
  { key: "email_person_tracking", id: "email-person", label: "person" },
] as const

/**
 * Settings > Pazarlama > E-posta ölçümü (docs/27 M5): counting opens and
 * clicks per campaign and automation (on by default, no one named), and
 * person-level measurement (off by default; only for customers who
 * consented to it, recorded on their page).
 */
export function EmailTrackingCard() {
  const { t } = useTranslation()
  const section = useQuery(sectionQuery<MarketingSettings>("marketing"))
  const save = useSaveSection<MarketingSettings>("marketing")
  const [draft, setDraft] = useState<Partial<TrackingSettings>>({})
  const stored = section.data?.values
  const values = stored ? { ...stored, ...draft } : null
  return (
    <SectionCard title={t(`${E}.title`)} description={t(`${E}.description`)}>
      {!values ? (
        <Skeleton className="h-28" />
      ) : (
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            save.mutate(draft, {
              onSuccess: () => {
                setDraft({})
                toast.success(t(`${E}.saved`))
              },
              onError: (failure) => toast.error(errorText(t, failure)),
            })
          }}
        >
          {SWITCHES.map((item) => (
            <div key={item.key} className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-0.5">
                <label htmlFor={item.id} className="text-sm font-medium">
                  {t(`${E}.${item.label}`)}
                </label>
                <span id={`${item.id}-hint`} className="text-[13px] text-muted-foreground">
                  {t(`${E}.${item.label}Hint`)}
                </span>
              </div>
              <Switch
                id={item.id}
                aria-describedby={`${item.id}-hint`}
                checked={values[item.key]}
                // Person-level rows need the counting under them
                disabled={item.key === "email_person_tracking" && !values.email_measure_enabled}
                onCheckedChange={(checked) => {
                  setDraft((current) => ({ ...current, [item.key]: checked }))
                }}
              />
            </div>
          ))}
          <div className="flex justify-end">
            <Button type="submit" disabled={Object.keys(draft).length === 0 || save.isPending}>
              {save.isPending ? <Loader2 className="animate-spin" /> : null}
              {t("common.save")}
            </Button>
          </div>
        </form>
      )}
    </SectionCard>
  )
}
