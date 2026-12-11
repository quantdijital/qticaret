import type { MedusaContainer } from "@medusajs/framework/types"
import { logger } from "../lib/logging"
import { STAFF_APP_SESSION_MODULE } from "../modules/staff-app-session"
import type StaffAppSessionModuleService from "../modules/staff-app-session/service"

// docs/kvkk-envanter.md §4: an ended app session is kept this long after its end
const KEEP_DAYS = 30

/** Staff app sessions ended (signed out, revoked or expired) over KEEP_DAYS ago go (adr/0094). */
export default async function staffAppSessionRetention(container: MedusaContainer) {
  const before = new Date(Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000)
  const service = container.resolve<StaffAppSessionModuleService>(STAFF_APP_SESSION_MODULE)
  const removed = await service.purgeEnded(before)
  if (removed > 0) {
    logger.info({ event: "staff_app.sessions_pruned", removed })
  }
  // adr/0094 Ek 2026-12-11b: a one-step sign-in's handoff, a day after it expired
  const handoffs = await service.purgeHandoffs(new Date(Date.now() - 24 * 60 * 60 * 1000))
  if (handoffs > 0) {
    logger.info({ event: "staff_app.handoffs_pruned", removed: handoffs })
  }
}

export const config = {
  name: "staff-app-session-retention",
  schedule: "50 3 * * *",
}
