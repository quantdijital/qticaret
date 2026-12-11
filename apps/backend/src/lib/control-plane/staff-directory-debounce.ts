import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../logging"
import { sendStaffDirectory } from "./staff-directory"

/**
 * The staff directory sent once a burst of staff changes settles (PR #737
 * review M2): each `user.*` event puts the send off to five seconds after
 * the last one, and only one send runs at a time; a change during a send
 * makes one more send after it. Each send reads the whole set afresh, so
 * the last one carries every change.
 *
 * In-process on purpose: a shop is one Medusa instance (adr/0001), and two
 * processes that both send are still correct, since the control plane
 * keeps the set with the later `sent_at` (409 `out_of_order` otherwise).
 * A lock in Redis would buy nothing but fewer requests. Never throws.
 */

export const STAFF_DIRECTORY_DEBOUNCE_MS = 5_000

type Container = Pick<MedusaContainer, "resolve">

export interface StaffDirectoryScheduler {
  /** A staff change: the send runs once the changes settle. */
  schedule(container: Container): void
}

export interface StaffDirectorySchedulerOptions {
  send?: ((container: Container) => Promise<unknown>) | undefined
  delayMs?: number | undefined
}

export function createStaffDirectoryScheduler(
  options: StaffDirectorySchedulerOptions = {}
): StaffDirectoryScheduler {
  const send = options.send ?? ((container: Container) => sendStaffDirectory(container))
  const delayMs = options.delayMs ?? STAFF_DIRECTORY_DEBOUNCE_MS
  let timer: ReturnType<typeof setTimeout> | null = null
  let latest: Container | null = null
  let running = false
  let again = false

  const arm = () => {
    if (timer) {
      clearTimeout(timer)
    }
    timer = setTimeout(() => void run(), delayMs)
    // A pending send never holds the process open
    timer.unref()
  }

  const run = async () => {
    timer = null
    const container = latest
    if (!container) {
      return
    }
    if (running) {
      again = true
      return
    }
    running = true
    try {
      await send(container)
    } catch (error) {
      logger.error({ event: "control_plane.staff_directory_failed", err: errorSummary(error) })
    } finally {
      running = false
      if (again) {
        again = false
        arm()
      }
    }
  }

  return {
    schedule(container) {
      latest = container
      arm()
    },
  }
}

/** The process's scheduler, which the `user.*` subscriber feeds. */
export const staffDirectoryScheduler = createStaffDirectoryScheduler()
