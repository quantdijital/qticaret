import { model } from "@medusajs/framework/utils"
import {
  MAILBOX_MX_STATES,
  MAILBOX_ORDER_STATUSES,
  MAILBOX_STATUSES,
  MAILBOX_SUSPEND_REASONS,
  PAYMENT_METHODS,
} from "@qticaret/types/control-plane"

/**
 * A shop's domain with mailboxes on (docs/27 §6.2, M7): its provider
 * (`mailcow`, later a reseller), and the domain's MX as last read
 * (`forwarding`: the free forwarding takes the mail, mailboxes cannot be
 * on beside it).
 */
export const MailboxDomain = model
  .define("mailbox_domain", {
    id: model.id({ prefix: "mbdom" }).primaryKey(),
    tenant_id: model.text(),
    domain: model.text(),
    provider: model.text(),
    mx_state: model.enum([...MAILBOX_MX_STATES]).default("unknown"),
    mx_checked_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["tenant_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["domain"], unique: true, where: "deleted_at IS NULL" },
  ])

/**
 * One mailbox (personal data, KVKK: its address may be a person's name).
 * The address and the limits it was made with; never a password, never
 * the person's name (the provider holds those). `creating` while the
 * provider makes it: a row stuck there is a make that died (the next
 * change of the shop deletes it at the provider first, then here).
 * `orphan`: a make that failed and the provider would not take back
 * (security review O1); kept, it holds its place and is deleted at the
 * provider by the next change, the owner or the teardown. `suspended`:
 * no login, no sending; `suspended_reason` says why (the shop is not
 * served, O2; its allowance went down, M7 kalan 7; staff) and so who may
 * let it go again: a reopened shop only the `tenant` ones.
 */
export const MailboxAccount = model
  .define("mailbox_account", {
    id: model.id({ prefix: "mbx" }).primaryKey(),
    tenant_id: model.text(),
    domain: model.text(),
    local_part: model.text(),
    status: model.enum([...MAILBOX_STATUSES, "orphan"]).default("creating"),
    suspended_reason: model.enum([...MAILBOX_SUSPEND_REASONS]).nullable(),
    quota_mb: model.number(),
    sends_per_hour: model.number(),
  })
  .indexes([
    { on: ["domain", "local_part"], unique: true, where: "deleted_at IS NULL" },
    { on: ["tenant_id"], where: "deleted_at IS NULL" },
  ])

/**
 * More mailboxes asked for (docs/27 M7), the AI top-up's path (adr/0085
 * K11): `pending` until staff mark it paid (its mailboxes count from
 * then) or cancel it (a paid one cancelled takes its mailboxes back off
 * the allowance). The monthly price as it was when asked for, kuruş. A
 * shop has at most one pending request.
 */
export const MailboxOrder = model
  .define("mailbox_order", {
    id: model.id({ prefix: "mbord" }).primaryKey(),
    tenant_id: model.text(),
    count: model.number(),
    unit_price: model.number(),
    currency: model.text(),
    status: model.enum([...MAILBOX_ORDER_STATUSES]).default("pending"),
    method: model.enum([...PAYMENT_METHODS]).nullable(),
    reference: model.text().nullable(),
    requested_by: model.text().nullable(),
    decided_by: model.text().nullable(),
    requested_at: model.dateTime(),
    decided_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["tenant_id"], unique: true, where: "status = 'pending' AND deleted_at IS NULL" },
    { on: ["tenant_id", "status"], where: "deleted_at IS NULL" },
    { on: ["status", "requested_at"], where: "deleted_at IS NULL" },
  ])
