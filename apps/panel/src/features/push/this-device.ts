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

export function writeThisDevice(record: ThisDevice): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(record))
  } catch {
    // A browser that keeps nothing: the setting finds this device off next time
  }
}

export function clearThisDevice(): void {
  try {
    window.localStorage.removeItem(KEY)
  } catch {
    // Nothing kept, nothing to clear
  }
}
