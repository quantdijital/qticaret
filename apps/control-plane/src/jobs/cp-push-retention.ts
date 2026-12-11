import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { errorSummary } from "@qticaret/server-kit"
import { forgetStalePushDevices } from "../workflows/cp-push/retention"

export const CP_PUSH_RETENTION_LOCK = "cp-push-retention"

/**
 * Platform staff's push devices kept bounded (adr/0094 Ek 2026-12-11,
 * docs/kvkk-envanter.md §5): nightly, a device whose browser has not
 * registered it for 90 days is deleted for good. One run at a time.
 */
export default async function cpPushRetentionJob(container: MedusaContainer): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const removed = await container
      .resolve(Modules.LOCKING)
      .execute(CP_PUSH_RETENTION_LOCK, () => forgetStalePushDevices(container, new Date()), {
        timeout: 1,
      })
    if (removed > 0) {
      logger.info(`cp.push_retention ${JSON.stringify({ removed })}`)
    }
  } catch (error) {
    logger.warn(`cp.push_retention_skipped ${JSON.stringify({ err: errorSummary(error) })}`)
  }
}

export const config = {
  name: "cp-push-retention",
  schedule: "17 3 * * *",
}
