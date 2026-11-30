import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../lib/logging"
import { emailTransport } from "../lib/messaging/email"
import { flushOutbox, pruneOutbox } from "../lib/messaging/email/relay-outbox"

const LOCK = "email-outbox"
// A settled row keeps ids and the outcome a week, for questions; no message is in it
const KEEP_MS = 7 * 24 * 60 * 60 * 1000

/**
 * The outbox's tries (docs/27 M1): e-mails the relay could not take yet go
 * again through the instance's transport, whichever it is now (the relay,
 * or Resend after a switch back: "Resend'e tek ayarla dönülür"); one
 * process at a time. Settled rows older than a week go.
 */
export default async function emailOutboxJob(container: MedusaContainer): Promise<void> {
  const transport = emailTransport()
  try {
    await container.resolve(Modules.LOCKING).execute(
      LOCK,
      async () => {
        if (transport) {
          const tally = await flushOutbox(container, transport)
          if (tally.sent + tally.retry + tally.failed > 0) {
            logger.info({ event: "messaging.outbox_flushed", ...tally })
          }
        }
        await pruneOutbox(container, new Date(Date.now() - KEEP_MS))
      },
      { timeout: 1 }
    )
  } catch (error) {
    logger.warn({ event: "messaging.outbox_skipped", err: errorSummary(error) })
  }
}

export const config = {
  name: "email-outbox",
  schedule: "* * * * *",
}
