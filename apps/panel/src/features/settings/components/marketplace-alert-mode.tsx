import { useTranslation } from "react-i18next"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import type { NotificationSettings } from "@/features/settings/api/sections"

type Mode = NotificationSettings["alert_marketplace_issues"]

const MODES: readonly Mode[] = ["instant", "daily", "off"]
const K = "settings.notifications.alerts.items.alert_marketplace_issues"

/**
 * "Pazaryeri sorunları" e-mail (docs/entegrasyonlar/pazaryeri-standardi.md
 * §3, §7 decision 4): grouped at once (default), a daily summary, or off.
 */
export function MarketplaceAlertMode({
  value,
  onChange,
}: {
  value: Mode
  onChange: (mode: Mode) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span id="staff-marketplace-title" className="text-sm font-medium">
          {t(`${K}.title`)}
        </span>
        <span id="staff-marketplace-hint" className="text-[13px] text-muted-foreground">
          {t(`${K}.hint`)}
        </span>
      </div>
      <Select
        value={value}
        onValueChange={(next) => {
          onChange(next as Mode)
        }}
      >
        <SelectTrigger
          aria-labelledby="staff-marketplace-title"
          aria-describedby="staff-marketplace-hint"
          className="w-56 shrink-0"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MODES.map((mode) => (
            <SelectItem key={mode} value={mode}>
              {t(`${K}.modes.${mode}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
