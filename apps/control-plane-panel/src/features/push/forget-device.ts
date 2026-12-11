import { removePushDevice } from "./api"
import { unsubscribeBrowser } from "./browser"
import { clearThisDevice, readThisDevice } from "./this-device"

/** How long signing out waits for this; past it, it signs out anyway. */
export const FORGET_WAIT_MS = 3_000

/**
 * As the member signs out (adr/0094 Ek 2026-12-11; the shop panel's
 * copy): this device's record removed on the server, while the session
 * still holds, and the browser's subscription dropped, so a phone left
 * signed out gets no more pushes.
 * Best effort and short: it never fails or holds up signing out.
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
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    work,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, wait)
    }),
  ])
  clearTimeout(timer)
}
