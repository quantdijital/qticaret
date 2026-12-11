import i18next from "i18next"
import { nativePlatform } from "@/features/native/platform"
import { readAppDevice } from "./app-device"
import { panelPathOf } from "./panel-path"

/**
 * How the store app's pushes show on the phone (adr/0094 §9).
 * - A channel of its own on Android, `shop_alerts` ("Mağaza bildirimleri"),
 *   high importance so a push drops down as a banner; the server sends
 *   every push to it (`android.notification.channel_id`, backend
 *   lib/clients/fcm.ts). Made as the app starts; making it again changes
 *   only its name and description.
 * - A push arriving while the app is open: iOS shows it itself
 *   (`presentationOptions`, capacitor.config.ts); Android's FCM shows
 *   nothing then (its own rule), so the app posts it as a local
 *   notification on the same channel. In the background the phone shows
 *   the push and the app is never told of it, so it is never shown twice.
 * The plugins are loaded with `import()`: the web panel never fetches them.
 */

export const SHOP_CHANNEL = "shop_alerts"

/** The shop's channel made on Android (`createChannel`); quiet when it cannot be. */
export async function createShopChannel(): Promise<void> {
  if (nativePlatform() !== "android") {
    return
  }
  try {
    const { FirebaseMessaging, Importance } = await import("@capacitor-firebase/messaging")
    await FirebaseMessaging.createChannel({
      id: SHOP_CHANNEL,
      name: i18next.t("settings.notifications.push.app.channelName"),
      description: i18next.t("settings.notifications.push.app.channelDescription"),
      importance: Importance.High,
    })
  } catch {
    // An Android before 8 (no channels), or no Firebase in this build: FCM's own channel
  }
}

/** Whether the app is in front now; a push heard in the background is the phone's to show. */
async function inFront(): Promise<boolean> {
  try {
    const { App } = await import("@capacitor/app")
    return (await App.getState()).isActive
  } catch {
    return document.visibilityState === "visible"
  }
}

// A local notification's id is a 32-bit number; each push its own, none replacing another
let nextId = Math.floor(Date.now() / 1000) % 1_000_000_000

/** What `notificationReceived` hands over (`@capacitor-firebase/messaging`'s `Notification`). */
export interface ReceivedPush {
  title?: string
  body?: string
  data?: unknown
}

/**
 * A push heard while the app is open, shown on Android as the phone would
 * have in the background: its title and line on the shop's channel, its
 * page (a panel path only, else the home) kept for the tap. Quiet.
 */
export async function showOpenAppPush(push: ReceivedPush): Promise<void> {
  if (nativePlatform() !== "android" || (!push.title && !push.body)) {
    return
  }
  try {
    // Push on here for a member, never one left (signed out, session ended): a token
    // not yet dropped may still bring their pushes (security review of PR #758, D2)
    const held = await readAppDevice()
    if (!held || held.forgotten || !(await inFront())) {
      return
    }
    const { LocalNotifications } = await import("@capacitor/local-notifications")
    nextId = (nextId + 1) % 2_147_483_647
    await LocalNotifications.schedule({
      notifications: [
        {
          id: nextId,
          title: push.title ?? "",
          body: push.body ?? "",
          channelId: SHOP_CHANNEL,
          extra: { url: panelPathOf(push.data) },
        },
      ],
    })
  } catch {
    // No permission, or no plugin: the bell still has it
  }
}
