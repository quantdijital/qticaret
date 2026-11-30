import { model } from "@medusajs/framework/utils"

/**
 * Marketing e-mail credits (docs/27 M2), kept beside the AI credits so a
 * paid top-up request (`ai_credit_order`, `product` = `email_marketing`)
 * adds them in the same transaction. A parallel ledger, not the AI one:
 * no daily cap, no operations, bought credits do not expire.
 *
 * Never written through the ORM: every change is one conditional SQL
 * statement in `service-email.ts`; the database refuses a negative balance,
 * a ledger row's change and a second charge of one message.
 */

export const EMAIL_CREDIT_ENTRY_KINDS = ["grant_plan_monthly", "grant_purchase", "expire"] as const
export type EmailCreditEntryKind = (typeof EMAIL_CREDIT_ENTRY_KINDS)[number]

export const EMAIL_CREDIT_BUCKETS = ["plan", "purchased"] as const
export type EmailCreditBucket = (typeof EMAIL_CREDIT_BUCKETS)[number]

export const EMAIL_CREDIT_CHARGE_STATUSES = ["charged", "released"] as const

/**
 * A shop's e-mail wallet: this month's allowance (`plan_balance` for
 * `plan_period`, an Istanbul month; it does not carry over) and the
 * credits bought (`purchased_balance`).
 */
export const EmailCreditWallet = model
  .define("email_credit_wallet", {
    id: model.id({ prefix: "emwal" }).primaryKey(),
    tenant_id: model.text(),
    plan_balance: model.number().default(0),
    plan_period: model.text().nullable(),
    /** The allowance `plan_period` was granted with (the panel's "of N"). */
    plan_allowance: model.number().default(0),
    purchased_balance: model.number().default(0),
  })
  .indexes([{ on: ["tenant_id"], unique: true, where: "deleted_at IS NULL" }])

/**
 * The grants and expiries, append-only: a month's allowance once
 * (`grant_ref` `plan:<shop>:<month>`), a paid request once (`order:<id>`).
 * Spends are the charges below, one row per message.
 */
export const EmailCreditEntry = model
  .define("email_credit_entry", {
    id: model.id({ prefix: "ement" }).primaryKey(),
    tenant_id: model.text(),
    kind: model.enum([...EMAIL_CREDIT_ENTRY_KINDS]),
    amount: model.number(),
    bucket: model.enum([...EMAIL_CREDIT_BUCKETS]),
    grant_ref: model.text().nullable(),
    note: model.text().nullable(),
    actor: model.text(),
  })
  .indexes([
    { on: ["tenant_id", "created_at"], where: "deleted_at IS NULL" },
    { on: ["grant_ref"], unique: true, where: "grant_ref IS NOT NULL AND deleted_at IS NULL" },
  ])

/**
 * One marketing message's credit, under the shop's own message key (the
 * relay's idempotency key): taken once, whatever the retries; given back
 * (`released`) when the send failed, and taken again by a later try.
 */
export const EmailCreditCharge = model
  .define("email_credit_charge", {
    id: model.id({ prefix: "emchg" }).primaryKey(),
    tenant_id: model.text(),
    message_key: model.text(),
    bucket: model.enum([...EMAIL_CREDIT_BUCKETS]),
    status: model.enum([...EMAIL_CREDIT_CHARGE_STATUSES]).default("charged"),
    /** The Istanbul month the credit was taken in (`YYYY-MM`). */
    period: model.text(),
  })
  .indexes([
    { on: ["tenant_id", "message_key"], unique: true, where: "deleted_at IS NULL" },
    { on: ["tenant_id", "period"], where: "deleted_at IS NULL" },
  ])
