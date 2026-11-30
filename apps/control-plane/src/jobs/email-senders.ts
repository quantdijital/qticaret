import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { errorSummary } from "@qticaret/server-kit"
import { fairUseCheckDue, warnFairUse } from "../lib/email-credits/fair-use"
import { emailRelaySetup } from "../lib/email-relay/env"
import { emailSendingIn } from "../workflows/modules"

/**
 * The e-mail relay's upkeep (docs/27 M1), one process at a time: senders
 * waiting for their DNS asked of SES (verified once DKIM passes), and the
 * relay's message rows older than 35 days removed (the day's cap reads
 * today's; idempotency keys are a shop's retries of hours, not weeks);
 * once a day the shops past the transactional fair use named to the
 * operators (`warnFairUse`).
 */

const LOCK = "cp-email-senders"
const KEEP_MS = 35 * 24 * 60 * 60 * 1000
const BATCH = 50

async function upkeep(container: MedusaContainer): Promise<{ verified: number; pruned: number }> {
  const setup = emailRelaySetup()
  const sending = emailSendingIn(container)
  let verified = 0
  if (setup) {
    const pending = await sending.listEmailSenders({ status: "pending_dns" }, { take: BATCH })
    for (const sender of pending) {
      if (await setup.ses.identityVerified(sender.domain).catch(() => false)) {
        await sending.updateEmailSenders({ id: sender.id, status: "verified" })
        verified += 1
      }
    }
  }
  const pruned = await sending.pruneMessages(new Date(Date.now() - KEEP_MS))
  const now = new Date()
  if (fairUseCheckDue(now)) {
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    await warnFairUse(container, now, (event, fields) => {
      logger.warn(`${event} ${JSON.stringify(fields)}`)
    })
  }
  return { verified, pruned }
}

export default async function emailSendersJob(container: MedusaContainer): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const result = await container
      .resolve(Modules.LOCKING)
      .execute(LOCK, () => upkeep(container), { timeout: 1 })
    if (result.verified > 0 || result.pruned > 0) {
      logger.info(`cp.email_senders ${JSON.stringify(result)}`)
    }
  } catch (error) {
    logger.warn(`cp.email_senders_skipped ${JSON.stringify({ err: errorSummary(error) })}`)
  }
}

export const config = {
  name: "cp-email-senders",
  schedule: "*/10 * * * *",
}
