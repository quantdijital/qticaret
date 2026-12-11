import { isNativeApp } from "@/features/native/platform"
import { removePushDevice } from "./api"
import { forgetAppDevice } from "./app-push"
import { unsubscribeBrowser } from "./browser"
import { clearThisDevice, readThisDevice } from "./this-device"

/** How long signing out waits for this; past it, it signs out anyway. */
export const FORGET_WAIT_MS = 3_000

/**
 * As the member signs out (adr/0094 §4): this device's record removed on
 * the server, while the session still holds, and the browser's
 * subscription dropped, so a phone left signed out gets no more pushes.
 * In the store app, this phone's FCM record and token the same way
 * (app-push.ts). Best effort and short: it never fails or holds up
 * signing out.
 */
export async function forgetThisDevice(wait = FORGET_WAIT_MS): Promise<void> {
  const record = readThisDevice()
  const work = (async () => {
    if (record) {
      try {
        await removePushDevice(record.device_id)
      } catch {
        // Gone already, or the server is away: its failed sends remove it later
      }
    }
    await unsubscribeBrowser()
    clearThisDevice()
  })()
  const app = isNativeApp() ? forgetAppDevice() : Promise.resolve()
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    Promise.all([work, app]),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, wait)
    }),
  ])
  clearTimeout(timer)
}
