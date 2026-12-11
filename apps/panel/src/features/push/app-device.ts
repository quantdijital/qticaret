/**
 * Which of the member's devices this phone is, in the store app (adr/0094
 * §9): the server's list never holds a token, so the app keeps the
 * device's id beside the FCM token it registered, and whose it is. Kept
 * with Capacitor Preferences (a WebView's storage may be cleared), as the
 * app lock's setting is. Lost, the setting shows this phone off; turning
 * it on registers it again.
 */

const KEY = "qt.push.app-device.v1"

export interface AppDevice {
  user_id: string
  device_id: string
  token: string
  /**
   * Its member signed out but the token could not be dropped at FCM: push
   * is off here, and the next opening drops the token before anything else.
   */
  forgotten?: boolean
}

const isRecord = (value: unknown): value is AppDevice => {
  const record = value as Partial<AppDevice> | null
  return (
    typeof record?.user_id === "string" &&
    typeof record.device_id === "string" &&
    typeof record.token === "string" &&
    (record.forgotten === undefined || typeof record.forgotten === "boolean")
  )
}

export async function readAppDevice(): Promise<AppDevice | null> {
  try {
    const { Preferences } = await import("@capacitor/preferences")
    const value: unknown = JSON.parse((await Preferences.get({ key: KEY })).value ?? "null")
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

/** Kept, or not: without it, this phone is no one's here. */
export async function writeAppDevice(record: AppDevice): Promise<boolean> {
  try {
    const { Preferences } = await import("@capacitor/preferences")
    await Preferences.set({ key: KEY, value: JSON.stringify(record) })
    return true
  } catch {
    return false
  }
}

export async function clearAppDevice(): Promise<void> {
  try {
    const { Preferences } = await import("@capacitor/preferences")
    await Preferences.remove({ key: KEY })
  } catch {
    // Nothing kept, nothing to clear
  }
}
