import { useQuery } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"
import { useState } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { SUMMARY_MODES, sectionQuery, useSaveSection } from "@/features/settings/api/sections"
import type { NotificationSettings, SummaryMode } from "@/features/settings/api/sections"
import { SummarySampleButton } from "@/features/settings/components/summary-sample-button"
import { hourText } from "@/features/settings/api/summary-email"
import { errorText } from "@/lib/errors"

const S = "settings.notifications.summary"
const HOURS = Array.from({ length: 24 }, (_, hour) => hour)
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const

type Draft = Pick<
  NotificationSettings,
  "summary_mode" | "summary_hour" | "summary_weekday" | "summary_skip_empty"
>

/** A row: the setting's name and hint on the left, its control on the right. */
function Row({
  id,
  title,
  hint,
  children,
}: {
  id: string
  title: string
  hint?: string
  children: ReactNode
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span id={`${id}-title`} className="text-sm font-medium">
          {title}
        </span>
        {hint ? (
          <span id={`${id}-hint`} className="text-[13px] text-muted-foreground">
            {hint}
          </span>
        ) : null}
      </div>
      {children}
    </div>
  )
}

/**
 * Settings > Messages > Staff: the summary e-mail (Özet e-postası), a
 * short morning mail of yesterday's or last week's numbers and what waits.
 * Off until turned on; owners get it, other members ask on their own
 * account. A sample goes to the person asking before they turn it on.
 */
export function SummaryEmailCard() {
  const { t } = useTranslation()
  const section = useQuery(sectionQuery<NotificationSettings>("notifications"))
  const save = useSaveSection<NotificationSettings>("notifications")
  const stored = section.data?.values
  const [draft, setDraft] = useState<Partial<Draft>>({})
  if (!stored) {
    return (
      <SectionCard title={t(`${S}.title`)} description={t(`${S}.description`)}>
        <Skeleton className="h-32" />
      </SectionCard>
    )
  }
  const value: Draft = {
    summary_mode: draft.summary_mode ?? stored.summary_mode,
    summary_hour: draft.summary_hour ?? stored.summary_hour,
    summary_weekday: draft.summary_weekday ?? stored.summary_weekday,
    summary_skip_empty: draft.summary_skip_empty ?? stored.summary_skip_empty,
  }
  const weekly = value.summary_mode === "weekly" || value.summary_mode === "both"
  const change = (next: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...next }))
  }
  return (
    <SectionCard title={t(`${S}.title`)} description={t(`${S}.description`)}>
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate(draft, {
            onSuccess: () => {
              setDraft({})
              toast.success(t(`${S}.saved`))
            },
            onError: (failure) => toast.error(errorText(t, failure)),
          })
        }}
      >
        <Row id="summary-mode" title={t(`${S}.mode`)} hint={t(`${S}.modeHint`)}>
          <Select
            value={value.summary_mode}
            onValueChange={(next) => {
              change({ summary_mode: next as SummaryMode })
            }}
          >
            <SelectTrigger
              aria-labelledby="summary-mode-title"
              aria-describedby="summary-mode-hint"
              className="w-56 shrink-0"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SUMMARY_MODES.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {t(`${S}.modes.${mode}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        {value.summary_mode === "off" ? null : (
          <>
            <Row id="summary-hour" title={t(`${S}.hour`)} hint={t(`${S}.hourHint`)}>
              <Select
                value={String(value.summary_hour)}
                onValueChange={(next) => {
                  change({ summary_hour: Number(next) })
                }}
              >
                <SelectTrigger
                  aria-labelledby="summary-hour-title"
                  aria-describedby="summary-hour-hint"
                  className="w-32 shrink-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {HOURS.map((hour) => (
                    <SelectItem key={hour} value={String(hour)}>
                      {hourText(hour)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Row>
            {weekly ? (
              <Row id="summary-weekday" title={t(`${S}.weekday`)}>
                <Select
                  value={String(value.summary_weekday)}
                  onValueChange={(next) => {
                    change({ summary_weekday: Number(next) })
                  }}
                >
                  <SelectTrigger aria-labelledby="summary-weekday-title" className="w-40 shrink-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WEEKDAYS.map((day) => (
                      <SelectItem key={day} value={String(day)}>
                        {t(`${S}.weekdays.${String(day)}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Row>
            ) : null}
            <Row id="summary-skip" title={t(`${S}.skipEmpty`)} hint={t(`${S}.skipEmptyHint`)}>
              <Switch
                aria-labelledby="summary-skip-title"
                aria-describedby="summary-skip-hint"
                checked={value.summary_skip_empty}
                onCheckedChange={(checked) => {
                  change({ summary_skip_empty: checked })
                }}
              />
            </Row>
          </>
        )}
        <p className="text-[13px] text-muted-foreground">{t(`${S}.recipients`)}</p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <SummarySampleButton kind={value.summary_mode === "weekly" ? "weekly" : "daily"} />
          <Button type="submit" disabled={Object.keys(draft).length === 0 || save.isPending}>
            {save.isPending ? <Loader2 className="animate-spin" /> : null}
            {t("common.save")}
          </Button>
        </div>
      </form>
    </SectionCard>
  )
}
