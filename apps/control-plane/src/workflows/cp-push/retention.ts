import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { codeSummary } from "@qticaret/server-kit"
import { cpPushIn } from "../modules"

type Container = Pick<MedusaContainer, "resolve">

/** How long a device is kept after its browser last registered it (docs/kvkk-envanter.md §5). */
export const PUSH_DEVICE_KEEP_DAYS = 90
const DAY_MS = 24 * 60 * 60 * 1000

const BATCH = 500
// A night's work at most; a larger backlog is finished the nights after
const MAX_BATCHES = 20

/** A member's devices, all of them; how many. */
export async function forgetPushDevices(container: Container, userId: string): Promise<number> {
  const service = cpPushIn(container)
  const rows = (await service.listCpPushDevices(
    { user_id: userId },
    { select: ["id"], take: null }
  )) as { id: string }[]
  if (rows.length > 0) {
    await service.deleteCpPushDevices(rows.map((row) => row.id))
  }
  return rows.length
}

/**
 * A member's devices forgotten once their sign-in's security changed
 * (the shop's security review B2, PR #731): their 2FA reset, turned off
 * or set up again, their other sessions ended, deactivated or let back
 * in, a new role. A device a stolen session registered must not outlive
 * it; the member's own browser registers again when the panel opens.
 * Called where the sessions end (api/http/sessions.ts `endAllSessions`)
 * and on a role change; a failure is logged, never thrown, as the change
 * itself has been made.
 */
export async function forgetPushDevicesOnSecurityChange(
  container: Container,
  userId: string
): Promise<void> {
  await forgetPushDevices(container, userId).catch((error: unknown) => {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .warn(`cp.push_forget_failed ${JSON.stringify({ err: codeSummary(error) })}`)
  })
}

/**
 * Devices whose browser has not registered them for
 * `PUSH_DEVICE_KEEP_DAYS`: a browser no longer used, a phone given away.
 * Counted from the registration, never from a push reaching it. The
 * nightly `cp-push-retention` job runs it.
 */
export async function forgetStalePushDevices(container: Container, now: Date): Promise<number> {
  const service = cpPushIn(container)
  const cutoff = new Date(now.getTime() - PUSH_DEVICE_KEEP_DAYS * DAY_MS)
  let deleted = 0
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const rows = (await service.listCpPushDevices(
      { registered_at: { $lt: cutoff } },
      { select: ["id"], take: BATCH }
    )) as { id: string }[]
    if (rows.length > 0) {
      await service.deleteCpPushDevices(rows.map((row) => row.id))
      deleted += rows.length
    }
    if (rows.length < BATCH) {
      break
    }
  }
  return deleted
}
