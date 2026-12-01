import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { formatRelative } from "@qticaret/admin-ui/lib/format"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { syncTone } from "@/features/marketplaces/listing-state"
import { statusQuery } from "@/features/marketplaces/listings-api"
import type { SyncStatus } from "@/features/marketplaces/listings-api"

const S = "marketplaces.status"

const STATE_TONES: Readonly<Record<string, StatusTone>> = {
  active: "success",
  paused: "neutral",
  paused_zero: "neutral",
  suspended_auth: "danger",
  suspended_plan: "warning",
}

const TONE_TEXT: Readonly<Record<StatusTone, string>> = {
  neutral: "text-muted-foreground",
  info: "text-muted-foreground",
  success: "text-muted-foreground",
  warning: "text-warning-text",
  danger: "text-destructive-text",
}

function SyncAge({ sync }: { sync: SyncStatus }) {
  const { t } = useTranslation()
  const kind = t(`${S}.kinds.${sync.kind}`, { defaultValue: sync.kind })
  return (
    <span className={TONE_TEXT[syncTone(sync)]}>
      {sync.last_success_at
        ? t(`${S}.age`, { kind, age: formatRelative(sync.last_success_at) })
        : t(`${S}.never`, { kind })}
    </span>
  )
}

/**
 * Every tab's head line (standard §3): the channel's state, "Son eşitleme:
 * ilan 1 saat önce · stok 2 dakika önce" (amber after a failure, red once
 * stalled), and a warning when the account is bound to another copy; a
 * channel the shop paused says what still runs.
 */
export function StatusLine({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const status = useQuery(statusQuery(channel))
  if (!status.data) {
    return null
  }
  const { state, bound, syncs } = status.data
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <StatusBadge tone={STATE_TONES[state] ?? "neutral"}>
          {t(`${S}.states.${state}`, { defaultValue: state })}
        </StatusBadge>
        {syncs.length > 0 ? (
          <span className="flex flex-wrap items-center gap-x-1.5">
            <span className="text-muted-foreground">{t(`${S}.lastSync`)}</span>
            {syncs.map((sync, index) => (
              <span key={sync.kind}>
                {index > 0 ? <span className="text-muted-foreground"> · </span> : null}
                <SyncAge sync={sync} />
              </span>
            ))}
          </span>
        ) : (
          <span className="text-muted-foreground">{t(`${S}.noSync`)}</span>
        )}
      </div>
      {bound === "elsewhere" ? (
        <Alert variant="destructive">
          <AlertDescription>{t(`${S}.boundElsewhere`)}</AlertDescription>
        </Alert>
      ) : null}
      {state === "paused" || state === "paused_zero" ? (
        <Alert>
          <AlertDescription>{t(`${S}.pausedNotes.${state}`)}</AlertDescription>
        </Alert>
      ) : null}
      {state === "suspended_auth" ? (
        <Alert variant="destructive">
          <AlertDescription>{t(`${S}.suspendedAuth`)}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}
