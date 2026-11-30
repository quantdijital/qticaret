import { model } from "@medusajs/framework/utils"
import { EMAIL_STREAMS } from "@qticaret/types/control-plane"

/**
 * One message the relay took (adr/0090 §3): the shop's idempotency key
 * (the same key sends once), its stream and day (the day's cap counts
 * these; M2's credits will too) and SES's message id once sent; null while
 * it is being sent. Ids only: no address, subject or body is kept.
 */
export const EmailRelayMessage = model
  .define("email_relay_message", {
    id: model.id({ prefix: "emmsg" }).primaryKey(),
    tenant_id: model.text(),
    idempotency_key: model.text(),
    stream: model.enum([...EMAIL_STREAMS]),
    /** The UTC day it was taken, `YYYY-MM-DD`. */
    day: model.text(),
    ses_message_id: model.text().nullable(),
    /** SES refused it and its credit could not go back (docs/27 M2: the reconcile gives it back). */
    failed_at: model.dateTime().nullable(),
    /**
     * SES's answer never came (a timeout, a 5xx, a retried call): the message
     * may have gone. Never let go as stale; the shop hears the final
     * `uncertain`; an SES event for it settles it (its id kept, this cleared).
     */
    uncertain_at: model.dateTime().nullable(),
    /** Handed to SES (before the call): never let go as stale after it (security review DÜŞÜK-2). */
    sending_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["tenant_id", "idempotency_key"], unique: true, where: "deleted_at IS NULL" },
    { on: ["tenant_id", "day"], where: "deleted_at IS NULL" },
    { on: ["failed_at"], where: "failed_at IS NOT NULL AND deleted_at IS NULL" },
  ])
