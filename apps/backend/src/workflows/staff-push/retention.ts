import type { MedusaContainer } from "@medusajs/framework/types"
import { RETENTION_DAYS, cutoffOf } from "../../lib/compliance/retention"
import { STAFF_PUSH_MODULE } from "../../modules/staff-push"
import type StaffPushModuleService from "../../modules/staff-push/service"

type Container = Pick<MedusaContainer, "resolve">

const BATCH = 500
// A night's work at most; a larger backlog is finished the nights after
const MAX_BATCHES = 20

/** A member's devices, all of them: they left the team (workflows/staff/remove-member.ts). */
export async function forgetStaffPushDevices(
  container: Container,
  userId: string
): Promise<number> {
  const service = container.resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
  const rows = (await service.listStaffPushDevices(
    { user_id: userId },
    { select: ["id"], take: null }
  )) as { id: string }[]
  if (rows.length > 0) {
    await service.deleteStaffPushDevices(rows.map((row) => row.id))
  }
  return rows.length
}

/**
 * Devices not seen for `RETENTION_DAYS.staffPushDevice` (adr/0094 §4):
 * a browser no longer used, a phone given away. Seen means registered or
 * reached by a push; the nightly `compliance-retention` job runs it.
 */
export async function forgetStalePushDevices(container: Container, now: Date): Promise<number> {
  const service = container.resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
  const cutoff = cutoffOf(RETENTION_DAYS.staffPushDevice, now)
  let deleted = 0
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const rows = (await service.listStaffPushDevices(
      { last_seen_at: { $lt: cutoff } },
      { select: ["id"], take: BATCH }
    )) as { id: string }[]
    if (rows.length > 0) {
      await service.deleteStaffPushDevices(rows.map((row) => row.id))
      deleted += rows.length
    }
    if (rows.length < BATCH) {
      break
    }
  }
  return deleted
}
