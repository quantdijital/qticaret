import { model } from "@medusajs/framework/utils"

/** The ready-made marketing automations this table keeps sends of (docs/27 M4). */
export const AUTOMATION_KINDS = ["welcome", "review_request", "winback", "price_drop"] as const
export type AutomationKind = (typeof AUTOMATION_KINDS)[number]

/**
 * One automation e-mail to one recipient for one reason (docs/27 M4): the
 * claim taken before it is sent, then what the send came to. Its key
 * (automation, subject, period) is unique, so a run that comes twice, or
 * two runs at once, send it once: the subject is what it is about (the
 * address's hash for a welcome, the order, the customer, the wishlist
 * line) and the period which time (once, the last order, the price).
 * Ids and a keyed hash only; the address is read again at send time.
 */
export const AutomationSend = model
  .define("automation_send", {
    id: model.id({ prefix: "autosend" }).primaryKey(),
    automation: model.enum([...AUTOMATION_KINDS]),
    subject_key: model.text(),
    period_key: model.text(),
    /** The recipient's keyed hash (`messaging.recipientOf`), for the per-recipient gap. */
    recipient_hash: model.text(),
    customer_id: model.text().nullable(),
    /** What the message is read from: the consent, order, customer or wishlist line. */
    source_id: model.text(),
    /** Facts the send was decided on (prices in kuruş, a promotion's id); never personal data. */
    facts: model.json().nullable(),
    /** Pending until it is tried, then deliver()'s outcome. */
    outcome: model.text(),
  })
  .indexes([
    {
      on: ["automation", "subject_key", "period_key"],
      unique: true,
      where: "deleted_at IS NULL",
    },
    { on: ["recipient_hash", "created_at"], where: "deleted_at IS NULL" },
    { on: ["automation", "outcome", "created_at"], where: "deleted_at IS NULL" },
  ])
