import { model } from "@medusajs/framework/utils"
import { EMAIL_SENDER_STATUSES } from "@qticaret/types/control-plane"

/**
 * A shop's sending domain at Amazon SES (adr/0090 §2, docs/27 M1): its own
 * SES tenant, the domain identity (Easy DKIM, MAIL FROM `bounce.<domain>`)
 * associated with it and with the two shared configuration sets. The DNS
 * records the shop's panel shows are kept as SES gave them (no secret in
 * them). `paused`: SES paused the tenant (its EventBridge event, `paused_cause`).
 */
export const EmailSender = model
  .define("email_sender", {
    id: model.id({ prefix: "emsnd" }).primaryKey(),
    tenant_id: model.text(),
    domain: model.text(),
    ses_tenant_name: model.text(),
    status: model.enum([...EMAIL_SENDER_STATUSES]),
    dns_records: model.json(),
    paused_cause: model.text().nullable(),
    /** docs/27 M1 warm-up: when SES took the shop's first relayed marketing message. */
    warmup_started_at: model.dateTime().nullable(),
    /** Since when its bounce or complaint rate holds the ramp (`warmup.ts`). */
    warmup_held_at: model.dateTime().nullable(),
    /** The staff's own marketing day limit (null: the ramp's). */
    warmup_override: model.number().nullable(),
    /** Marketing e-mails SES took on its ramp (`warmup.ts`: a step needs its volume too). */
    warmup_sent: model.number().default(0),
  })
  .indexes([
    { on: ["tenant_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["domain"], unique: true, where: "deleted_at IS NULL" },
    { on: ["ses_tenant_name"], unique: true, where: "deleted_at IS NULL" },
  ])
