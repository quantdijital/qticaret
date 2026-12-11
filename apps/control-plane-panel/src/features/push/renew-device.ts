import { useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { isThrough, useMe } from "@/features/auth/api"
import { PUSH_DEVICES_KEY, registerPushDevice } from "./api"
import {
  currentSubscription,
  notificationPermission,
  subscriptionBody,
  unsubscribeBrowser,
} from "./browser"
import { deviceLabel } from "./device-label"
import { clearThisDevice, readThisDevice, writeThisDevice } from "./this-device"

/**
 * This browser's subscription saved again as the panel opens (adr/0094 Ek
 * 2026-12-11; the shop panel's renew-device.ts): the control plane drops a
 * member's devices when their 2FA, sessions or role change and counts a
 * device's age from its last registration, so a device still subscribed
 * comes back and stays. A subscription another member left here (a shared
 * computer), or one with no record of whose it is (site data cleared), is
 * dropped instead: their pushes are not this member's to see, and this
 * member never turned push on here; they turn it on from "Hesabım" by
 * hand. Quiet: a refusal (push off on the server, no session) changes
 * nothing.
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
  // member, who did not turn it on here (the shop panel's security review, PR #734)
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

/** Renews this device once the signed-in member is through; from the panel's shell. */
export function useRenewPushDevice() {
  const client = useQueryClient()
  const me = useMe()
  // Granted and past 2FA this session: the push routes answer only then
  const userId = me && isThrough(me) ? me.id : null
  useEffect(() => {
    if (!userId || renewed.has(userId)) {
      return
    }
    renewed.add(userId)
    renewThisDevice(userId)
      .then((saved) => {
        if (saved) {
          void client.invalidateQueries({ queryKey: PUSH_DEVICES_KEY })
        }
      })
      .catch(() => {
        // Push off here, or the session went: the setting offers it again
      })
  }, [client, userId])
}
