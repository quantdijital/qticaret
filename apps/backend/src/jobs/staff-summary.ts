import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../lib/logging"
import { sendDueSummaries } from "../workflows/messaging/summary/send"
import { isLockBusy } from "../workflows/pricing/price-history"

/** How long a run waits for one already going (seconds); past this the next run takes over. */
const WAIT_S = 30

/**
 * The summary e-mail (Özet e-postası): every hour, the periods due now
 * (the shop's hour, Turkey time, for a few hours after it) go to each
 * owner and member who asked, once per period. One run at a time; the
 * period is claimed per member before the send, so a second process or
 * a restart finds it taken. Nothing of a mail is logged, only counts.
 */
export default async function staffSummary(container: MedusaContainer): Promise<void> {
  try {
    const tally = await container
      .resolve(Modules.LOCKING)
      .execute("staff-summary", () => sendDueSummaries(container), { timeout: WAIT_S })
    if (tally.sent + tally.quiet + tally.failed > 0) {
      logger.info({ event: "messaging.summary_run", ...tally })
    }
  } catch (error) {
    if (isLockBusy(error)) {
      logger.warn({ event: "messaging.summary_busy" })
      return
    }
    logger.warn({ event: "messaging.summary_run_failed", err: errorSummary(error) })
  }
}

export const config = {
  name: "staff-summary",
  // Every hour at :05, after the hour's own jobs; the shop's hour decides who is due
  schedule: "5 * * * *",
}
