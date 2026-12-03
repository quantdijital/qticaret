import { CalendarRange } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { PeriodPicker } from "@qticaret/admin-ui/patterns/period-picker"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@qticaret/admin-ui/ui/popover"
import { formatDate } from "@qticaret/admin-ui/lib/format"
import { AI_USAGE_PRESETS, earliestUsageDay } from "@/features/ai/api/usage-report"
import type { AiUsageRange } from "@/features/ai/api/usage-report"
import { turkishDay } from "@/features/reports/range"

const R = "ai.usageReport.range"

/**
 * The usage report's days: this month, last month, the last 7 days, or a
 * range of Turkey days at most twelve months back (the server holds it
 * to the same).
 */
export function AiUsageRangePicker({
  value,
  onChange,
}: {
  value: AiUsageRange
  onChange: (next: AiUsageRange) => void
}) {
  const { t } = useTranslation()
  const today = turkishDay(new Date())
  const earliest = earliestUsageDay(today)
  const custom = value.period === "custom" ? value : null
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(custom?.from ?? `${today.slice(0, 7)}-01`)
  const [to, setTo] = useState(custom?.to ?? today)
  const valid = from !== "" && to !== "" && from >= earliest && from <= to && to <= today
  return (
    <div className="flex flex-wrap items-center gap-2">
      <PeriodPicker
        periods={AI_USAGE_PRESETS}
        labelOf={(key) => t(`${R}.${key}`)}
        value={value.period === "custom" ? null : value.period}
        onChange={(period) => {
          onChange({ period })
        }}
      />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant={custom ? "secondary" : "outline"} className="shadow-card">
            <CalendarRange aria-hidden="true" />
            {custom
              ? t("period.custom.chosen", {
                  from: formatDate(custom.from),
                  to: formatDate(custom.to),
                })
              : t("period.custom.label")}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72">
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              if (!valid) {
                return
              }
              setOpen(false)
              onChange({ period: "custom", from, to })
            }}
          >
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("period.custom.from")}
              <Input
                type="date"
                value={from}
                min={earliest}
                max={today}
                onChange={(event) => {
                  setFrom(event.target.value)
                }}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("period.custom.to")}
              <Input
                type="date"
                value={to}
                min={from}
                max={today}
                onChange={(event) => {
                  setTo(event.target.value)
                }}
              />
            </label>
            <p className="text-xs text-muted-foreground">{t(`${R}.hint`)}</p>
            <Button type="submit" disabled={!valid}>
              {t("period.custom.apply")}
            </Button>
          </form>
        </PopoverContent>
      </Popover>
    </div>
  )
}
