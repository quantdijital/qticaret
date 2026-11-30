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
  })
  .indexes([
    { on: ["tenant_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["domain"], unique: true, where: "deleted_at IS NULL" },
    { on: ["ses_tenant_name"], unique: true, where: "deleted_at IS NULL" },
  ])
