import { model } from "@medusajs/framework/utils"

/**
 * An e-mail on its way to the control plane's relay (docs/27 M1, adr/0090
 * §3): written before the first try, so a relay outage loses nothing;
 * tried again with a growing wait until it goes or is given up. The
 * rendered message is kept only while it waits, encrypted (`PII_ENCRYPTION_KEY`),
 * and wiped once it is sent or given up; the row keeps ids and the outcome.
 * The key is the notification's: the same key is one row, one e-mail.
 */
export const EmailOutbox = model
  .define("email_outbox", {
    id: model.id({ prefix: "emout" }).primaryKey(),
    idempotency_key: model.text(),
    stream: model.enum(["transactional", "marketing"]),
    status: model.enum(["pending", "sent", "failed"]),
    /** The rendered e-mail, encrypted; null once sent or given up. */
    payload_encrypted: model.text().nullable(),
    attempts: model.number().default(0),
    /** When it may be tried next (a try in hand holds it a while: its lease). */
    next_attempt_at: model.dateTime(),
    /** The last failure's code (ours, never the provider's words). */
    last_error: model.text().nullable(),
    message_id: model.text().nullable(),
    settled_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["idempotency_key"], unique: true, where: "deleted_at IS NULL" },
    { on: ["status", "next_attempt_at"], where: "deleted_at IS NULL" },
  ])
