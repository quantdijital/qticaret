import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { errorSummary } from "@qticaret/server-kit"
import type { TenantStatus } from "@qticaret/types/control-plane"
import { staffDirectoryIn, tenantsIn } from "../workflows/modules"

export const STAFF_DIRECTORY_RETENTION_LOCK = "cp-staff-directory-retention"

/** A shop that has not reported its staff for this long is dropped from the directory. */
export const DIRECTORY_STALE_MS = 3 * 24 * 60 * 60 * 1000

/** The shops whose rows go whatever their time: closing and closed ones (KVKK §5). */
const RETIRED: TenantStatus[] = ["closing", "closed"]

/** What the retention removes at `now`: retired shops' rows, and rows unreported for three days. */
export async function pruneStaffDirectory(
  container: Pick<MedusaContainer, "resolve">,
  now: Date = new Date()
): Promise<number> {
  const retired = await tenantsIn(container).listTenants(
    { status: RETIRED },
    { select: ["id"], take: 10_000 }
  )
  return await staffDirectoryIn(container).dropRetired(
    retired.map((tenant) => tenant.id),
    new Date(now.getTime() - DIRECTORY_STALE_MS)
  )
}

/**
 * The staff directory kept to what is current (adr/0094 Ek 2026-12-11 §5,
 * KVKK §5): daily, a closing or closed shop's rows go, and so does every
 * shop's set it has not reported for three days (a shop reports hourly;
 * a person removed from a shop goes with its next report anyway). One run at a time.
 */
export default async function staffDirectoryRetentionJob(
  container: MedusaContainer
): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const removed = await container
      .resolve(Modules.LOCKING)
      .execute(STAFF_DIRECTORY_RETENTION_LOCK, () => pruneStaffDirectory(container), {
        timeout: 1,
      })
    if (removed > 0) {
      logger.info(`cp.staff_directory_retention ${JSON.stringify({ removed })}`)
    }
  } catch (error) {
    logger.warn(
      `cp.staff_directory_retention_skipped ${JSON.stringify({ err: errorSummary(error) })}`
    )
  }
}

export const config = {
  name: "cp-staff-directory-retention",
  schedule: "17 4 * * *",
}
