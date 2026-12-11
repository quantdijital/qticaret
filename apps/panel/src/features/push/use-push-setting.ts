import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { useCurrentUser } from "@/features/auth/api/me"
import { errorText } from "@/lib/errors"
import {
  PUSH_DEVICES_KEY,
  myPushDevicesQuery,
  useRegisterPushDevice,
  useRemovePushDevice,
} from "./api"
import type { PushDevice } from "./api"
import {
  currentSubscription,
  notificationPermission,
  pushSupport,
  subscribeBrowser,
  subscriptionBody,
  unsubscribeBrowser,
} from "./browser"
import { deviceLabel } from "./device-label"
import { clearThisDevice, readThisDevice, writeThisDevice } from "./this-device"

const P = "settings.notifications.push"

/** What the setting can offer on this browser, in the order it is checked. */
export type PushState =
  "loading" | "ios-install" | "unsupported" | "server-off" | "denied" | "ready"

/**
 * One's own push on this device (adr/0094 §2, §4): whether this browser
 * can get it, whether it is on, and turning it on or off. The permission
 * is asked only on the member's click, before anything is awaited (an
 * iPhone asks only then).
 */
export function usePushSetting() {
  const { t } = useTranslation()
  const client = useQueryClient()
  const user = useCurrentUser()
  const [support] = useState(pushSupport)
  const [permission, setPermission] = useState(notificationPermission)
  const [busy, setBusy] = useState(false)
  const server = useQuery(myPushDevicesQuery())
  // The browser's subscription, read again whenever the devices are
  const browser = useQuery({
    queryKey: [...PUSH_DEVICES_KEY, "browser"],
    queryFn: async () => (await currentSubscription())?.endpoint ?? null,
    enabled: support === "ok",
    staleTime: Infinity,
  })
  const register = useRegisterPushDevice()
  const remove = useRemovePushDevice()

  const data = server.data
  const record = readThisDevice()
  const current: PushDevice | null =
    data && user && record?.user_id === user.id && record.endpoint === browser.data
      ? (data.devices.find((device) => device.id === record.device_id) ?? null)
      : null

  const state: PushState =
    support !== "ok"
      ? support
      : !data || browser.isPending
        ? "loading"
        : !data.enabled
          ? "server-off"
          : permission === "denied"
            ? "denied"
            : "ready"

  const refreshBrowser = () => client.invalidateQueries({ queryKey: PUSH_DEVICES_KEY })

  const enable = async () => {
    const key = data?.public_key
    if (!user || !key) {
      return
    }
    setBusy(true)
    try {
      // Straight from the click: nothing awaited before the question
      const answer =
        Notification.permission === "granted" ? "granted" : await Notification.requestPermission()
      setPermission(answer)
      if (answer !== "granted") {
        return
      }
      const subscription = await subscribeBrowser(key)
      // Not saved, or not known here as this member's: the subscription goes
      // too, never left for the next start to give to whoever signs in
      // (security review, PR #734)
      const saved = await register
        .mutateAsync({
          subscription: subscriptionBody(subscription),
          label: deviceLabel(navigator.userAgent, navigator.maxTouchPoints),
        })
        .catch(async (failure: unknown) => {
          await unsubscribeBrowser()
          throw failure
        })
      const kept = writeThisDevice({
        user_id: user.id,
        device_id: saved.device.id,
        endpoint: subscription.endpoint,
      })
      if (!kept) {
        await remove.mutateAsync(saved.device.id).catch(() => undefined)
        await unsubscribeBrowser()
        await refreshBrowser()
        toast.error(t(`${P}.noStorage`))
        return
      }
      await refreshBrowser()
      toast.success(t(`${P}.enabled`))
    } catch (failure) {
      toast.error(errorText(t, failure))
    } finally {
      setBusy(false)
    }
  }

  /** A device removed; this one also drops its subscription. */
  const removeDevice = async (id: string) => {
    setBusy(true)
    try {
      await remove.mutateAsync(id)
      if (id === current?.id) {
        await unsubscribeBrowser()
        clearThisDevice()
        await refreshBrowser()
      }
      toast.success(t(id === current?.id ? `${P}.disabled` : `${P}.removed`))
    } catch (failure) {
      toast.error(errorText(t, failure))
    } finally {
      setBusy(false)
    }
  }

  const disable = async () => {
    if (current) {
      await removeDevice(current.id)
    }
  }

  return { state, data, current, busy, enable, disable, removeDevice }
}
