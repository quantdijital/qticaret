import { BellOff, Info } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { PushDeviceList } from "@/features/push/push-device-list"
import { PushDeviceOptions } from "@/features/push/push-device-options"
import { useAppPushSetting } from "@/features/push/use-app-push-setting"
import type { AppPushState } from "@/features/push/use-app-push-setting"

const P = "settings.notifications.push"

// What stands in place of the switch while this phone cannot take it
const NOTICES: Partial<Record<AppPushState, string>> = {
  "server-off": `${P}.states.serverOff`,
  unconfigured: `${P}.app.unconfigured`,
  denied: `${P}.app.denied`,
}

/**
 * My push card in the store app (adr/0094 §9): "Bu telefonda bildirim
 * al" asks the phone's permission on the tap, then registers this phone's
 * FCM token; its groups, a test push and one's devices as on the web
 * panel. A refused permission points to the phone's Settings; an app built
 * without the Firebase files, or push off on the server, says so.
 */
export function AppPushCard({ className }: { className?: string | undefined }) {
  const { t } = useTranslation()
  const { state, data, current, busy, enable, disable, removeDevice, openSettings } =
    useAppPushSetting()
  const notice = NOTICES[state]

  return (
    <SectionCard className={className} title={t(`${P}.title`)} description={t(`${P}.description`)}>
      {state === "loading" ? (
        <Skeleton className="h-24" />
      ) : (
        <div className="flex flex-col gap-5">
          {notice ? (
            <Alert role="note">
              {state === "unconfigured" ? <Info /> : <BellOff />}
              <AlertDescription className="gap-2">
                <span>{t(notice)}</span>
                {state === "denied" ? (
                  <Button type="button" variant="outline" size="sm" onClick={openSettings}>
                    {t(`${P}.app.openSettings`)}
                  </Button>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : (
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-0.5">
                <label htmlFor="my-app-push" className="text-sm font-medium">
                  {t(`${P}.app.switch`)}
                </label>
                <span id="my-app-push-hint" className="text-[13px] text-muted-foreground">
                  {current
                    ? t(`${P}.thisDevice`, { label: current.label })
                    : t(`${P}.app.switchHint`)}
                </span>
              </div>
              <Switch
                id="my-app-push"
                aria-describedby="my-app-push-hint"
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
          {data?.fcm_enabled ? (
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
