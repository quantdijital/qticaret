import type { MedusaContainer } from "@medusajs/framework/types"
import { RETENTION_DAYS, cutoffOf } from "../../lib/compliance/retention"
import { errorSummary, logger } from "../../lib/logging"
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
 * A member's devices forgotten once their sign-in's security changed
 * (security review B2, PR #731): their password changed or was reset,
 * their other sessions ended, their 2FA reset or turned off, a new role.
 * A device a stolen session registered must not outlive it; the member's
 * own browser registers again. Called where the step-up windows end
 * (`endReauthWindows`); a failure is logged, never thrown, as the change
 * itself has been made.
 */
export async function forgetPushDevicesOnSecurityChange(
  container: Container,
  userId: string
): Promise<void> {
  await forgetStaffPushDevices(container, userId).catch((error: unknown) => {
    logger.warn({ event: "staff_push.forget_failed", err: errorSummary(error) })
  })
}

/**
 * Devices whose browser has not registered them for
 * `RETENTION_DAYS.staffPushDevice` (adr/0094 §4): a browser no longer used,
 * a phone given away. Counted from the registration, never from a push
 * reaching it (security review B2): a device someone else registered is not
 * kept alive by the shop's own alerts. The nightly `compliance-retention`
 * job runs it.
 */
export async function forgetStalePushDevices(container: Container, now: Date): Promise<number> {
  const service = container.resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
  const cutoff = cutoffOf(RETENTION_DAYS.staffPushDevice, now)
  let deleted = 0
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const rows = (await service.listStaffPushDevices(
      { registered_at: { $lt: cutoff } },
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
