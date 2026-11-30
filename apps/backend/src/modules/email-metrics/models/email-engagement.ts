import { model } from "@medusajs/framework/utils"

/**
 * A person's opens or clicks of one marketing e-mail (docs/27 M5): written
 * only when the shop turned person-level tracking on (`marketing.
 * email_person_tracking`) and the recipient consented to it (consent
 * channel `email_tracking`), both at send time and again at the open or
 * click. By keyed hash only, no address; one row per message counter,
 * person and kind, its count and first and last time. Gone 90 days after
 * its first event, or with a KVKK erasure.
 */
export const EmailEngagement = model
  .define("email_engagement", {
    id: model.id({ prefix: "emeng" }).primaryKey(),
    /** The counter: `campaign:<id>` or `template:<name>:<YYYY-MM>`. */
    metric_key: model.text(),
    recipient_hash: model.text(),
    kind: model.enum(["open", "click"]),
    count: model.number().default(1),
    first_at: model.dateTime(),
    last_at: model.dateTime(),
  })
  .indexes([
    {
      on: ["metric_key", "recipient_hash", "kind"],
      unique: true,
      where: "deleted_at IS NULL",
    },
    { on: ["recipient_hash"], where: "deleted_at IS NULL" },
    { on: ["first_at"], where: "deleted_at IS NULL" },
  ])
