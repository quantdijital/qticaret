import type { MedusaContainer } from "@medusajs/framework/types"
import { controlPlaneConfig } from "../lib/control-plane/config"
import { sendStaffDirectory } from "../lib/control-plane/staff-directory"
import { errorSummary, logger } from "../lib/logging"

/** The directory's rhythm (adr/0094 Ek 2026-12-11 §5): hourly, and once shortly after boot. */
export const DIRECTORY_EVERY_MS = 60 * 60 * 1000

// This process's last report; none yet after a boot, so the first run reports
let lastReport: number | null = null

/** Whether a run at `now` reports: the first after boot, then hourly (a minute's slack). */
export function directoryDue(last: number | null, now: number): boolean {
  return last === null || now - last >= DIRECTORY_EVERY_MS - 30_000
}

/**
 * The staff directory to the control plane (adr/0094 Ek 2026-12-11 §5).
 * The job runs every minute so the first report follows a boot within a
 * minute (the usage report's pattern); after that it reports hourly. A
 * staff change reports at once besides (`subscribers/staff-directory.ts`).
 * Unmanaged, it does nothing; a failure is logged by code, the next hour
 * is the retry.
 */
export default async function controlPlaneStaffDirectoryJob(
  container: MedusaContainer
): Promise<void> {
  if (!controlPlaneConfig().managed) {
    return
  }
  const now = Date.now()
  if (!directoryDue(lastReport, now)) {
    return
  }
  lastReport = now
  try {
    await sendStaffDirectory(container)
  } catch (error) {
    logger.error({ event: "control_plane.staff_directory_job_failed", err: errorSummary(error) })
  }
}

export const config = {
  name: "control-plane-staff-directory",
  schedule: "* * * * *",
}
