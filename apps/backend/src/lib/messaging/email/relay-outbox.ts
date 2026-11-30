import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../../logging"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import type MessagingModuleService from "../../../modules/messaging/service"
import { EMAIL_OUTBOX_MODULE } from "../../../modules/email-outbox"
import type EmailOutboxModuleService from "../../../modules/email-outbox/service"
import { attemptDelivery } from "./outbox"
import type { DeliveryOutcome, OutboxRow } from "./outbox"
import { RelayError } from "./relay"
import type { EmailTransport, OutgoingEmail } from "./transports"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The relay's way out (docs/27 M1): the e-mail goes into the outbox, then
 * one try now. Sent: SES's id. The relay down: the notification is taken
 * (the outbox's id) and the job sends it later, once. Given up for good:
 * the send fails as any provider's would (the notification is FAILURE);
 * a suppressed recipient is suppressed here too (`source: relay`), so the
 * shop stops sending to it. A send the relay calls `uncertain` (it may
 * have gone) is given up too and logged as an error: never a second e-mail.
 * A key already in the outbox is not sent twice.
 */

const outboxIn = (container: Container) =>
  container.resolve<EmailOutboxModuleService>(EMAIL_OUTBOX_MODULE)

/** What a try's outcome leaves behind: the shop's own suppression list, and the log. */
export async function settleOutcome(
  container: Container,
  row: OutboxRow,
  outcome: DeliveryOutcome
): Promise<void> {
  if (outcome.kind === "sent") {
    return
  }
  logger.warn({
    event: outcome.kind === "failed" ? "messaging.relay_given_up" : "messaging.relay_retry",
    template: row.email.template,
    code: outcome.code,
    attempts: row.attempts + 1,
  })
  if (outcome.kind === "failed" && outcome.code === "uncertain") {
    // The relay never learnt whether SES took it: given up, never sent twice;
    // the row keeps the code (`email_outbox`) and the operators hear it
    logger.error({ event: "messaging.relay_uncertain", template: row.email.template })
  }
  if (outcome.kind === "failed" && outcome.suppressed) {
    try {
      const messaging = container.resolve<MessagingModuleService>(MESSAGING_MODULE)
      if (messaging.recipientOf("email", row.email.to)) {
        await messaging.suppress({
          channel: "email",
          address: row.email.to,
          reason: "bounce",
          source: "relay",
          detail: "email_relay.suppressed",
        })
      }
    } catch (error) {
      logger.warn({ event: "messaging.relay_suppression_not_kept", err: errorSummary(error) })
    }
  }
}

export async function sendThroughOutbox(
  container: Container,
  transport: EmailTransport,
  email: OutgoingEmail
): Promise<{ id: string }> {
  const outbox = outboxIn(container)
  const now = new Date()
  const queued = await outbox.enqueue({ key: email.idempotencyKey, email, now })
  if (!queued.created) {
    if (queued.status === "failed") {
      throw new RelayError("outbox_failed", true)
    }
    // Waiting (the job sends it) or sent already: never a second e-mail
    return { id: queued.messageId ?? queued.id }
  }
  const row: OutboxRow = { id: queued.id, attempts: 0, email }
  const outcome = await attemptDelivery(outbox, transport, row, now)
  await settleOutcome(container, row, outcome)
  if (outcome.kind === "failed") {
    throw new RelayError(outcome.code, true)
  }
  return { id: outcome.kind === "sent" ? outcome.messageId : queued.id }
}

const BATCH = 50

/** The job's run: rows due now, each tried once; how many went, waited, were given up. */
export async function flushOutbox(
  container: Container,
  transport: EmailTransport,
  now: Date = new Date()
): Promise<Record<DeliveryOutcome["kind"], number>> {
  const outbox = outboxIn(container)
  const tally = { sent: 0, retry: 0, failed: 0 }
  for (const row of await outbox.claimDue(now, BATCH)) {
    const outcome = await attemptDelivery(outbox, transport, row, now)
    await settleOutcome(container, row, outcome)
    tally[outcome.kind] += 1
  }
  return tally
}

export const pruneOutbox = (container: Container, before: Date): Promise<number> =>
  outboxIn(container).prune(before)
