import type { MedusaContainer } from "@medusajs/framework/types"
import { logger } from "../lib/logging"
import { STAFF_APP_SESSION_MODULE } from "../modules/staff-app-session"
import type StaffAppSessionModuleService from "../modules/staff-app-session/service"

// docs/kvkk-envanter.md §4: an ended app session is kept this long after its end
const KEEP_DAYS = 30

/** Staff app sessions ended (signed out, revoked or expired) over KEEP_DAYS ago go (adr/0094). */
export default async function staffAppSessionRetention(container: MedusaContainer) {
  const before = new Date(Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000)
  const removed = await container
    .resolve<StaffAppSessionModuleService>(STAFF_APP_SESSION_MODULE)
    .purgeEnded(before)
  if (removed > 0) {
    logger.info({ event: "staff_app.sessions_pruned", removed })
  }
}

export const config = {
  name: "staff-app-session-retention",
  schedule: "50 3 * * *",
}
