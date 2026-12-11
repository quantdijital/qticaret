import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { useCurrentUser } from "@/features/auth/api/me"
import { openAppSettings } from "@/features/native/barcode"
import { errorText } from "@/lib/errors"
import { PUSH_DEVICES_KEY, myPushDevicesQuery, useRemovePushDevice } from "./api"
import type { PushDevice } from "./api"
import { readAppDevice } from "./app-device"
import {
  AppPushError,
  appPushPermission,
  askAppPushPermission,
  disableAppDevice,
  enableAppPush,
} from "./app-push"
import type { AppPushPermission } from "./app-push"

const P = "settings.notifications.push"

/** What the setting can offer on this phone, in the order it is checked. */
export type AppPushState = "loading" | "server-off" | "unconfigured" | "denied" | "ready"

// Found once (the app built without the owner's Firebase files): it stays so until a new build
let unconfiguredBuild = false

/**
 * One's own push on this phone, in the store app (adr/0094 §9): whether
 * the server sends app pushes (`fcm_enabled`), whether this build can get
 * them, the phone's permission (asked only on the member's tap), and
 * turning it on or off. The device list and its options are the web's.
 */
export function useAppPushSetting() {
  const { t } = useTranslation()
  const client = useQueryClient()
  const user = useCurrentUser()
  const [busy, setBusy] = useState(false)
  const [unconfigured, setUnconfigured] = useState(unconfiguredBuild)
  const server = useQuery(myPushDevicesQuery())
  // The phone's record and permission, read again with the devices and on coming
  // back to the app (the permission may have been allowed in the Settings app)
  const phone = useQuery({
    queryKey: [...PUSH_DEVICES_KEY, "app"],
    queryFn: async () => ({
      record: await readAppDevice(),
      permission: await appPushPermission().catch((): AppPushPermission => "prompt"),
    }),
    staleTime: Infinity,
    refetchOnWindowFocus: "always",
  })
  const remove = useRemovePushDevice()

  const data = server.data
  const record = phone.data?.record
  const current: PushDevice | null =
    // A record its member signed out of is no one's device (push off here)
    data && user && record?.user_id === user.id && !record.forgotten
      ? (data.devices.find((device) => device.id === record.device_id) ?? null)
      : null

  const state: AppPushState =
    !data || !phone.data
      ? "loading"
      : !data.fcm_enabled
        ? "server-off"
        : unconfigured
          ? "unconfigured"
          : phone.data.permission === "denied"
            ? "denied"
            : "ready"

  const refresh = () => client.invalidateQueries({ queryKey: PUSH_DEVICES_KEY })

  const enable = async () => {
    if (!user) {
      return
    }
    setBusy(true)
    try {
      const answer = await askAppPushPermission()
      if (answer !== "granted") {
        await refresh()
        return
      }
      await enableAppPush(user.id)
      await refresh()
      toast.success(t(`${P}.enabled`))
    } catch (failure) {
      if (failure instanceof AppPushError) {
        if (failure.reason === "unconfigured") {
          unconfiguredBuild = true
          setUnconfigured(true)
          return
        }
        toast.error(t(failure.reason === "no-storage" ? `${P}.app.noStorage` : `${P}.app.failed`))
        return
      }
      toast.error(errorText(t, failure))
    } finally {
      setBusy(false)
    }
  }

  /** A device removed; this phone also drops its token. */
  const removeDevice = async (id: string) => {
    setBusy(true)
    try {
      if (id === current?.id) {
        await disableAppDevice(id)
        await refresh()
      } else {
        await remove.mutateAsync(id)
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

  const openSettings = () => {
    openAppSettings().catch(() => undefined)
  }

  return { state, data, current, busy, enable, disable, removeDevice, openSettings }
}
