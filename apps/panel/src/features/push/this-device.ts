/**
 * Which of the member's devices this browser is: the server's list never
 * holds a subscription, so the browser keeps the device's id beside the
 * endpoint it registered, and whose it is (a shared computer: another
 * member's record is not theirs). Lost (cleared site data), the setting
 * shows this device off and turning it on registers it again.
 */

const KEY = "qticaret.push.device.v1"

export interface ThisDevice {
  user_id: string
  device_id: string
  endpoint: string
}

const isRecord = (value: unknown): value is ThisDevice => {
  const record = value as Partial<ThisDevice> | null
  return (
    typeof record?.user_id === "string" &&
    typeof record.device_id === "string" &&
    typeof record.endpoint === "string"
  )
}

export function readThisDevice(): ThisDevice | null {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "null")
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

/** Kept, or not (a browser that keeps nothing): without it, this device is no one's here. */
export function writeThisDevice(record: ThisDevice): boolean {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(record))
    return true
  } catch {
    return false
  }
}

export function clearThisDevice(): void {
  try {
    window.localStorage.removeItem(KEY)
  } catch {
    // Nothing kept, nothing to clear
  }
}
