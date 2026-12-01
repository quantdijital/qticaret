import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { codeSummary } from "@qticaret/server-kit"
import { supportDeskIn } from "../workflows/modules"

/**
 * Support images uploaded and never sent (adr/0061 Ek "Destek talepleri",
 * 2026-12-01; docs/kvkk-envanter.md: a day): dropped every hour, so a day
 * holds even when nobody uploads again (each upload also drops them). One
 * run at a time; a line only when something went.
 */
export default async function supportPendingImagesJob(container: MedusaContainer): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const removed = await container
      .resolve(Modules.LOCKING)
      .execute(
        "cp-support-pending-images",
        () => supportDeskIn(container).dropExpiredPending(new Date()),
        { timeout: 1 }
      )
    if (removed > 0) {
      logger.info(`cp.support_pending_images ${JSON.stringify({ removed })}`)
    }
  } catch (error) {
    logger.warn(`cp.support_pending_images_skipped ${JSON.stringify({ err: codeSummary(error) })}`)
  }
}

export const config = {
  name: "cp-support-pending-images",
  schedule: "17 * * * *",
}
