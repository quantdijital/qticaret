import i18next from "i18next"
import { holdAppLock } from "@/features/native/app-lock-store"
import { nativePlatform } from "@/features/native/platform"
import { registerAppPushDevice, removePushDevice } from "./api"
import type { PushDevice } from "./api"
import { clearAppDevice, readAppDevice, writeAppDevice } from "./app-device"
import type { AppDevice } from "./app-device"

/**
 * The store app's side of staff push (adr/0094 §9): the phone's FCM
 * registration token (`@capacitor-firebase/messaging`, on iPhone too: the
 * server talks to FCM only), saved for the member as a `kind: "fcm"`
 * device, renewed as the app opens and when FCM hands out a new token,
 * removed as the member signs out. Never a topic (README, "Push
 * notifications"). Called in the app only; the plugin is loaded with
 * `import()`, so the web panel never fetches it.
 */

export type AppPushPermission = "granted" | "denied" | "prompt"

/** Why this phone could not be registered; each has its own message. */
export type AppPushFailure = "unconfigured" | "no-storage" | "failed"

export class AppPushError extends Error {
  constructor(readonly reason: AppPushFailure) {
    super(`app_push_${reason}`)
  }
}

/** A first token on an iPhone waits for Apple's (APNs) one: a short wait, then again. */
export const TOKEN_RETRY_MS = 1_500
const TOKEN_TRIES = 3

/**
 * The plugin's module; the plugin is read from it where it is used. The
 * plugin itself is never a promise's value: Capacitor's plugin object
 * answers every name, `then` too, so a promise resolved with it calls
 * `FirebaseMessaging.then()`, which the phone does not have, and never
 * settles (the setting stayed "loading" on Android).
 */
const messaging = () => import("@capacitor-firebase/messaging")

/**
 * The app built without the owner's Firebase files (GoogleService-Info.plist,
 * google-services.json): iOS answers "unavailable", Android names FirebaseApp.
 */
export function isUnconfigured(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown }
  return (
    code === "UNAVAILABLE" ||
    (typeof message === "string" && /FirebaseApp|GoogleService|not configured/i.test(message))
  )
}

// One change at a time: the opening renewal, a new token and the setting never cross
let chain: Promise<unknown> = Promise.resolve()
function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = chain.then(work, work)
  chain = next.catch(() => undefined)
  return next
}

const asPermission = (state: string): AppPushPermission =>
  state === "granted" ? "granted" : state === "denied" ? "denied" : "prompt"

/** The notification permission as it stands; "prompt" while never asked. */
export async function appPushPermission(): Promise<AppPushPermission> {
  const { receive } = await (await messaging()).FirebaseMessaging.checkPermissions()
  return asPermission(receive)
}

/**
 * Asks the phone's permission (on the member's tap only); once refused,
 * iOS asks no more and only the Settings app can allow it. The prompt
 * sends the app to the background for a moment: that is not leaving it.
 */
export async function askAppPushPermission(): Promise<AppPushPermission> {
  const plugin = (await messaging()).FirebaseMessaging
  const held = asPermission((await plugin.checkPermissions()).receive)
  if (held !== "prompt") {
    return held
  }
  const release = holdAppLock()
  try {
    return asPermission((await plugin.requestPermissions()).receive)
  } finally {
    release()
  }
}

/** This phone's FCM token; `AppPushError("unconfigured")` without the Firebase files. */
export async function appPushToken(wait = TOKEN_RETRY_MS): Promise<string> {
  const plugin = (await messaging()).FirebaseMessaging
  for (let attempt = 1; attempt <= TOKEN_TRIES; attempt++) {
    try {
      const { token } = await plugin.getToken()
      if (token) {
        return token
      }
    } catch (error) {
      if (isUnconfigured(error)) {
        throw new AppPushError("unconfigured")
      }
    }
    if (attempt < TOKEN_TRIES) {
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
  throw new AppPushError("failed")
}

/**
 * The token dropped at FCM: nothing reaches it any more, and the server's
 * next send to it fails and removes its record. False when it could not be
 * (offline, not configured): the token may still get pushes.
 */
async function dropToken(): Promise<boolean> {
  try {
    await (await messaging()).FirebaseMessaging.deleteToken()
    return true
  } catch {
    return false
  }
}

/** Shown notifications gone (best effort): FCM's, and Android's own (app-push-display.ts). */
async function clearDelivered(): Promise<void> {
  try {
    await (await messaging()).FirebaseMessaging.removeAllDeliveredNotifications()
  } catch {
    // Nothing shown, or not configured
  }
  if (nativePlatform() === "android") {
    try {
      const { LocalNotifications } = await import("@capacitor/local-notifications")
      await LocalNotifications.removeAllDeliveredNotifications()
    } catch {
      // Nothing shown
    }
  }
}

/**
 * The phone's record once its member has left (signed out, or another
 * member's found): cleared only when the token was dropped, which is what
 * stops any further push. Otherwise kept and marked, so the next opening
 * drops the token again before anyone's push can reach the next member
 * (security review, PR #750).
 */
async function settleLeftRecord(held: AppDevice | null): Promise<void> {
  if (await dropToken()) {
    await clearAppDevice()
    return
  }
  if (held && !held.forgotten) {
    await writeAppDevice({ ...held, forgotten: true })
  }
}

/** The device's name in one's list: "iPhone · Uygulama", "Android · Uygulama". */
export function appDeviceLabel(platform: "ios" | "android"): string {
  const system = platform === "ios" ? "iPhone" : "Android"
  return `${system} · ${i18next.t("settings.notifications.push.app.labelSuffix")}`
}

/**
 * Saves `token` for the member and keeps whose it is. A token FCM changed
 * leaves its old record behind: removed, never a second device buzzing.
 * Not kept here, the new record goes too (nothing left for the next start
 * to give to whoever signs in).
 */
async function saveToken(userId: string, token: string, held: AppDevice | null) {
  const platform = nativePlatform()
  if (platform === "web") {
    throw new AppPushError("failed")
  }
  const { device } = await registerAppPushDevice({
    kind: "fcm",
    token,
    platform,
    label: appDeviceLabel(platform),
  })
  if (held?.user_id === userId && held.device_id !== device.id) {
    await removePushDevice(held.device_id).catch(() => undefined)
  }
  if (!(await writeAppDevice({ user_id: userId, device_id: device.id, token }))) {
    await removePushDevice(device.id).catch(() => undefined)
    await dropToken()
    throw new AppPushError("no-storage")
  }
  return device
}

/** This phone registered for the member; the permission is already granted. */
export function enableAppPush(userId: string): Promise<PushDevice> {
  return serial(async () => saveToken(userId, await appPushToken(), await readAppDevice()))
}

/**
 * Saved again as the app opens (the server drops a member's devices when
 * their password, 2FA, sessions or role change, and counts a device's age
 * from its last registration). Another member's record left on the phone
 * is dropped with its token (and their shown notifications), never taken
 * over; so is this member's own, left by a sign-out that could not drop
 * the token. None, and nothing happens (this member never turned push on
 * here). Quiet: the caller ignores a refusal.
 */
export function renewAppDevice(userId: string): Promise<boolean> {
  return serial(async () => {
    const held = await readAppDevice()
    if (!held) {
      return false
    }
    if (held.user_id !== userId || held.forgotten) {
      if (held.user_id !== userId) {
        await clearDelivered()
      }
      await settleLeftRecord(held)
      return false
    }
    if ((await appPushPermission()) !== "granted") {
      return false
    }
    await saveToken(userId, await appPushToken(), held)
    return true
  })
}

/** FCM handed out a new token (`tokenReceived`): saved when this phone is the member's and on. */
export function refreshAppToken(userId: string, token: string): Promise<boolean> {
  return serial(async () => {
    const held = await readAppDevice()
    if (held?.user_id !== userId || held.forgotten || held.token === token || !token) {
      return false
    }
    await saveToken(userId, token, held)
    return true
  })
}

/** This phone turned off from the setting: its record removed, its token dropped. */
export function disableAppDevice(deviceId: string): Promise<void> {
  return serial(async () => {
    await removePushDevice(deviceId)
    await dropToken()
    await clearAppDevice()
  })
}

/**
 * As the member signs out (adr/0094 §4): this phone's record removed on
 * the server while the session holds, its token dropped at FCM and its
 * shown notifications cleared, so a phone left signed out gets no more
 * pushes and shows the next member nothing of this one's. A token that
 * could not be dropped keeps the record for the next opening to retry
 * (`settleLeftRecord`). Never throws.
 */
export function forgetAppDevice(): Promise<void> {
  return serial(async () => {
    const held = await readAppDevice()
    if (held) {
      await removePushDevice(held.device_id).catch(() => undefined)
    }
    await clearDelivered()
    await settleLeftRecord(held)
  }).catch(() => undefined)
}

/**
 * The session ended without a sign-out (`forgetSession`): no session left
 * to remove the server's record with, so the token is dropped at FCM (the
 * server's next send fails and removes the record) and shown notifications
 * cleared; a token not dropped leaves the record marked (`settleLeftRecord`;
 * security review D2, PR #750). No record, nothing touched. Never throws.
 */
export function forgetEndedAppSession(): Promise<void> {
  return forgetHeld(() => true, true)
}

/**
 * A record left marked (its token could not be dropped) dropped again as
 * the app starts or comes back, signed in or not: no waiting for the next
 * sign-in (security review of PR #758, D2). Quiet.
 */
export function settleForgottenRecord(): Promise<void> {
  return forgetHeld((held) => held.forgotten === true, false)
}

// The record settled when `when` takes it, its shown notifications cleared first if asked
function forgetHeld(when: (held: AppDevice) => boolean, clear: boolean): Promise<void> {
  return serial(async () => {
    const held = await readAppDevice()
    if (!held || !when(held)) {
      return
    }
    if (clear) {
      await clearDelivered()
    }
    await settleLeftRecord(held)
  }).catch(() => undefined)
}
