import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { LOCK_AFTER_CHOICES } from "./app-lock"
import type { AppLockSettings } from "./app-lock"
import { confirmOwner, saveAppLockSettings, startAppLock, useAppLock } from "./app-lock-store"
import { canVerify, deviceSecurity } from "./biometric"
import type { DeviceSecurity } from "./biometric"
import { isNativeApp } from "./platform"

const L = "native.lock"

/**
 * Settings > Security > My account, in the store app only: the app lock
 * (Uygulama kilidi), on this device, and after how long away. Turning it
 * on asks the device first, so no one locks themselves out.
 */
export function AppLockCard({ className }: { className?: string }) {
  return isNativeApp() ? <NativeAppLockCard className={className} /> : null
}

function NativeAppLockCard({ className }: { className?: string | undefined }) {
  const { t } = useTranslation()
  const { settings } = useAppLock()
  const [security, setSecurity] = useState<DeviceSecurity | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let live = true
    // Started by the shell's lock already; once per run whoever comes first
    void startAppLock()
    void deviceSecurity()
      .then((found) => {
        if (live) {
          setSecurity(found)
        }
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  const method = t(`${L}.methods.${security?.kind ?? "none"}`)
  const save = async (next: AppLockSettings) => {
    setSaving(true)
    try {
      await saveAppLockSettings(next)
      toast.success(t(`${L}.saved`))
    } catch {
      toast.error(t(`${L}.saveFailed`))
    } finally {
      setSaving(false)
    }
  }
  const turn = async (on: boolean) => {
    if (!settings) {
      return
    }
    if (!on) {
      await save({ ...settings, enabled: false })
      return
    }
    if (security && !canVerify(security)) {
      toast.error(t(`${L}.unavailable`))
      return
    }
    const outcome = await confirmOwner({
      reason: t(`${L}.enableReason`),
      cancel: t(`${L}.cancel`),
    })
    if (outcome === "ok") {
      await save({ ...settings, enabled: true })
    } else if (outcome === "unavailable") {
      toast.error(t(`${L}.unavailable`))
    } else if (outcome === "failed") {
      toast.error(t(`${L}.failed`))
    }
  }
  return (
    <SectionCard
      className={className}
      title={t(`${L}.title`)}
      description={t(`${L}.description`, { method })}
    >
      {!settings ? (
        <Skeleton className="h-16" />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex items-start justify-between gap-4">
            <label htmlFor="app-lock" className="text-sm font-medium">
              {t(`${L}.switch`, { method })}
            </label>
            <Switch
              id="app-lock"
              checked={settings.enabled}
              disabled={saving}
              onCheckedChange={(checked) => {
                void turn(checked)
              }}
            />
          </div>
          <div className="flex items-start justify-between gap-4">
            <span id="app-lock-after" className="text-sm font-medium">
              {t(`${L}.after`)}
            </span>
            <Select
              value={String(settings.minutes)}
              disabled={saving || !settings.enabled}
              onValueChange={(next) => {
                void save({ ...settings, minutes: Number(next) })
              }}
            >
              <SelectTrigger aria-labelledby="app-lock-after" className="w-48 shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LOCK_AFTER_CHOICES.map((minutes) => (
                  <SelectItem key={minutes} value={String(minutes)}>
                    {minutes === 0
                      ? t(`${L}.immediately`)
                      : t(`${L}.afterMinutes`, { count: minutes })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}
    </SectionCard>
  )
}
