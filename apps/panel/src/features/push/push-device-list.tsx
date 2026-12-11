import { Smartphone } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Badge } from "@qticaret/admin-ui/ui/badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import type { PushDevice } from "./api"

const P = "settings.notifications.push"

interface PushDeviceListProps {
  devices: PushDevice[]
  /** This browser's device, marked as such. */
  currentId: string | null
  busy: boolean
  onRemove: (id: string) => void
}

/**
 * The member's own devices that get pushes (adr/0094 §4): each one's name
 * and when it was last seen, this one marked, any of them removed (a
 * phone sold or lost stops buzzing).
 */
export function PushDeviceList({ devices, currentId, busy, onRemove }: PushDeviceListProps) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{t(`${P}.devices`)}</h3>
      {devices.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">{t(`${P}.noDevices`)}</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-md border">
          {devices.map((device) => (
            <li key={device.id} className="flex items-center gap-3 px-3 py-2.5">
              <Smartphone aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-2 text-sm">
                  <span className="truncate">{device.label}</span>
                  {device.id === currentId ? (
                    <Badge variant="secondary">{t(`${P}.current`)}</Badge>
                  ) : null}
                </span>
                {device.last_seen_at ? (
                  <span className="text-[13px] text-muted-foreground">
                    {t(`${P}.lastSeen`, { date: formatDateTime(device.last_seen_at) })}
                  </span>
                ) : null}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                aria-label={t(`${P}.removeLabel`, { label: device.label })}
                onClick={() => {
                  onRemove(device.id)
                }}
              >
                {t(`${P}.remove`)}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
