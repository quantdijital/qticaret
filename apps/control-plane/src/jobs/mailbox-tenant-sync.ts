import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { errorSummary } from "@qticaret/server-kit"
import { syncAllMailboxes } from "../lib/mailbox/tenant-sync"

/**
 * The shops' mailboxes kept in step with their status (docs/27 M7,
 * security review O2), one process at a time: a suspended, closing or
 * closed shop's mailboxes stopped, a shop served again has them back.
 * A staff move does it at once (`syncMailboxesSoon`); this catches every
 * other path (billing, a terminal command, a provider that failed).
 */

const LOCK = "cp-mailbox-tenant-sync"

export default async function mailboxTenantSyncJob(container: MedusaContainer): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const result = await container
      .resolve(Modules.LOCKING)
      .execute(LOCK, () => syncAllMailboxes(container), { timeout: 1 })
    if (result.changed > 0 || result.failed > 0) {
      logger.info(`cp.mailbox_tenant_sync ${JSON.stringify(result)}`)
    }
  } catch (error) {
    logger.warn(`cp.mailbox_tenant_sync_skipped ${JSON.stringify({ err: errorSummary(error) })}`)
  }
}

export const config = {
  name: "cp-mailbox-tenant-sync",
  schedule: "*/10 * * * *",
}
