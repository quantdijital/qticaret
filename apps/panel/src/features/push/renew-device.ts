import { useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { useCurrentUser } from "@/features/auth/api/me"
import { useStaff } from "@/features/auth/api/staff"
import { isNativeApp } from "@/features/native/platform"
import { PUSH_DEVICES_KEY, registerPushDevice } from "./api"
import { refreshAppToken, renewAppDevice } from "./app-push"
import { listenAppToken } from "./app-push-listeners"
import {
  currentSubscription,
  notificationPermission,
  subscriptionBody,
  unsubscribeBrowser,
} from "./browser"
import { deviceLabel } from "./device-label"
import { clearThisDevice, readThisDevice, writeThisDevice } from "./this-device"

/**
 * This browser's subscription saved again as the panel opens (adr/0094
 * §4): the server drops a member's devices when their password, 2FA,
 * sessions or role change and counts a device's age from its last
 * registration, so a device still subscribed comes back and stays. A
 * subscription another member left here (a shared computer), or one with
 * no record of whose it is (site data cleared), is dropped instead: their
 * alerts are not this member's to see, and this member never turned push
 * on. Decided for a shared computer's privacy: never
 * take another member's subscription over; this member turns push on
 * from the setting, by hand (covered in renew-device.spec.ts). Quiet: a
 * refusal (push off on the server, no session) changes nothing.
 */
export async function renewThisDevice(userId: string): Promise<boolean> {
  if (notificationPermission() !== "granted") {
    return false
  }
  const subscription = await currentSubscription()
  if (!subscription) {
    return false
  }
  const record = readThisDevice()
  // Another member's, or no one's known (the record lost): never saved for this
  // member, who did not turn it on here (security review, PR #734)
  if (record?.user_id !== userId) {
    await unsubscribeBrowser()
    clearThisDevice()
    return false
  }
  const { device } = await registerPushDevice({
    subscription: subscriptionBody(subscription),
    label: deviceLabel(navigator.userAgent, navigator.maxTouchPoints),
  })
  writeThisDevice({ user_id: userId, device_id: device.id, endpoint: subscription.endpoint })
  return true
}

// Once a page load per member: a later sign-in on the same tab renews for them
const renewed = new Set<string>()

/**
 * Renews this device once the signed-in member is known; from the panel's
 * shell. In the store app: this phone's FCM token (app-push.ts), and again
 * whenever FCM hands out a new one.
 */
export function useRenewPushDevice() {
  const client = useQueryClient()
  const userId = useCurrentUser()?.id
  const staff = useStaff()
  // A member, known: a support session (the platform's operator) has no devices here
  const member = staff !== undefined && !staff.support
  useEffect(() => {
    if (!userId || !member || renewed.has(userId)) {
      return
    }
    renewed.add(userId)
    const renew = isNativeApp() ? renewAppDevice(userId) : renewThisDevice(userId)
    renew
      .then((saved) => {
        if (saved) {
          void client.invalidateQueries({ queryKey: PUSH_DEVICES_KEY })
        }
      })
      .catch(() => {
        // Push off here, or the session went: the setting offers it again
      })
  }, [client, member, userId])
  useEffect(() => {
    if (!userId || !member || !isNativeApp()) {
      return
    }
    return listenAppToken((token) => {
      refreshAppToken(userId, token)
        .then((saved) => {
          if (saved) {
            void client.invalidateQueries({ queryKey: PUSH_DEVICES_KEY })
          }
        })
        .catch(() => {
          // Refused or offline: the next opening renews it
        })
    })
  }, [client, member, userId])
}
