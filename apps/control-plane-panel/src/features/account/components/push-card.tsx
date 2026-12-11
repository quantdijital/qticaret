import { BellOff, Info } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { PushDeviceList } from "@/features/push/push-device-list"
import { PushDeviceOptions } from "@/features/push/push-device-options"
import { usePushSetting } from "@/features/push/use-push-setting"
import type { PushState } from "@/features/push/use-push-setting"

const P = "account.push"

// What stands in place of the switch while this browser cannot take it
const NOTICES: Partial<Record<PushState, string>> = {
  "ios-install": `${P}.states.iosInstall`,
  unsupported: `${P}.states.unsupported`,
  "server-off": `${P}.states.serverOff`,
  denied: `${P}.states.denied`,
}

/**
 * "Hesabım": one's own push notifications (adr/0094 Ek 2026-12-11; the
 * shop panel's my-push-card.tsx). "Bu cihazda bildirim al" asks the
 * browser's permission on the click, then this device gets the pushes
 * of the groups ticked (only those the member's role reads); a test
 * push shows it works; one's devices are listed and removed here. When
 * this browser cannot (an iPhone outside the home screen, push off on the
 * server, permission blocked) it says what to do instead.
 */
export function PushCard({ className }: { className?: string }) {
  const { t } = useTranslation()
  const { state, data, current, busy, enable, disable, removeDevice } = usePushSetting()
  const notice = NOTICES[state]

  return (
    <SectionCard className={className} title={t(`${P}.title`)} description={t(`${P}.description`)}>
      {state === "loading" ? (
        <Skeleton className="h-24" />
      ) : (
        <div className="flex flex-col gap-5">
          {notice ? (
            <Alert role="note">
              {state === "denied" || state === "server-off" ? <BellOff /> : <Info />}
              <AlertDescription>{t(notice)}</AlertDescription>
            </Alert>
          ) : (
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-0.5">
                <label htmlFor="my-push" className="text-sm font-medium">
                  {t(`${P}.switch`)}
                </label>
                <span id="my-push-hint" className="text-[13px] text-muted-foreground">
                  {current ? t(`${P}.thisDevice`, { label: current.label }) : t(`${P}.switchHint`)}
                </span>
              </div>
              <Switch
                id="my-push"
                aria-describedby="my-push-hint"
                checked={current !== null}
                disabled={busy}
                onCheckedChange={(checked) => {
                  void (checked ? enable() : disable())
                }}
              />
            </div>
          )}
          {current && data && state === "ready" ? (
            <PushDeviceOptions device={current} groups={data.groups} />
          ) : null}
          {data?.enabled ? (
            <PushDeviceList
              devices={data.devices}
              currentId={current?.id ?? null}
              busy={busy}
              onRemove={(id) => {
                void removeDevice(id)
              }}
            />
          ) : null}
        </div>
      )}
    </SectionCard>
  )
}
