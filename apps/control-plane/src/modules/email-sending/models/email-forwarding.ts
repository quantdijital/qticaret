import { model } from "@medusajs/framework/utils"
import {
  EMAIL_FORWARD_AUTO_OFF_REASONS,
  EMAIL_FORWARD_MX_STATES,
  EMAIL_FORWARD_STOP_REASONS,
  EMAIL_FORWARD_TARGET_STATUSES,
} from "@qticaret/types/control-plane"

/**
 * Free forwarding (docs/27 §6.1, M6). One setting row per shop: on or off
 * (off by default), the catch-all's target (null: off, the default) and
 * the domain's MX as last read (`other`: forwarding cannot be on).
 */
export const EmailForwarding = model
  .define("email_forwarding", {
    id: model.id({ prefix: "emfwd" }).primaryKey(),
    tenant_id: model.text(),
    enabled: model.boolean().default(false),
    catch_all_target_id: model.text().nullable(),
    mx_state: model.enum([...EMAIL_FORWARD_MX_STATES]).default("unknown"),
    mx_checked_at: model.dateTime().nullable(),
    // Review O-2: turned off by us (too many complaints or bounces); cleared when turned on
    auto_off_reason: model.enum([...EMAIL_FORWARD_AUTO_OFF_REASONS]).nullable(),
    auto_off_at: model.dateTime().nullable(),
    // Review D-4: the SES tenant the shop's identity was associated with (teardown takes it off)
    ses_tenant_name: model.text().nullable(),
  })
  .indexes([{ on: ["tenant_id"], unique: true, where: "deleted_at IS NULL" }])

/**
 * An address a shop forwards to (personal data, KVKK): sealed with the
 * control plane's master key (envelope, `address_sealed`) because a
 * forward must reach it, and its keyed hash (`CP_HASH_KEY`) to find a
 * repeat. Used only once `verified`: the six-digit code sent to it is kept
 * as a keyed hash, expires, and allows a few attempts.
 */
export const EmailForwardTarget = model
  .define("email_forward_target", {
    id: model.id({ prefix: "emfwt" }).primaryKey(),
    tenant_id: model.text(),
    address_sealed: model.text(),
    address_hash: model.text(),
    status: model.enum([...EMAIL_FORWARD_TARGET_STATUSES]).default("pending"),
    code_hash: model.text().nullable(),
    code_expires_at: model.dateTime().nullable(),
    code_sent_at: model.dateTime().nullable(),
    code_attempts: model.number().default(0),
    verified_at: model.dateTime().nullable(),
    // Review O-1: stopped for this shop alone (back to `pending`; a new code verifies it)
    stopped_reason: model.enum([...EMAIL_FORWARD_STOP_REASONS]).nullable(),
    stopped_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["tenant_id", "address_hash"], unique: true, where: "deleted_at IS NULL" }])

/** `<local_part>@<domain>` → a target; `*` is the catch-all, kept on the setting row instead. */
export const EmailForwardRoute = model
  .define("email_forward_route", {
    id: model.id({ prefix: "emfwr" }).primaryKey(),
    tenant_id: model.text(),
    local_part: model.text(),
    target_id: model.text(),
  })
  .indexes([{ on: ["tenant_id", "local_part"], unique: true, where: "deleted_at IS NULL" }])

/**
 * One received message forwarded to one target: SES's receipt id (a
 * repeated notification forwards once), the UTC day (the day's cap counts
 * these) and the sent message's id. Ids only: no address, subject or body.
 */
export const EmailForwardMessage = model
  .define("email_forward_message", {
    id: model.id({ prefix: "emfwm" }).primaryKey(),
    tenant_id: model.text(),
    inbound_id: model.text(),
    target_id: model.text(),
    day: model.text(),
    ses_message_id: model.text().nullable(),
  })
  .indexes([
    { on: ["inbound_id", "target_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["tenant_id", "day"], where: "deleted_at IS NULL" },
  ])

/**
 * A day's count under a cap, taken in one statement (review O1, D5): the
 * shop's forwards (`forwards`), its code e-mails (`codes`) and, by the
 * target address's keyed hash, that address's code e-mails
 * (`codes:<hash>`) and code attempts (`attempts:<hash>`). Kept after the
 * target is removed, so removing and adding it again goes on counting.
 * Ids and hashes only; pruned with the forwarded ids.
 */
export const EmailForwardCounter = model
  .define("email_forward_counter", {
    id: model.id({ prefix: "emfwc" }).primaryKey(),
    tenant_id: model.text(),
    scope: model.text(),
    day: model.text(),
    count: model.number().default(0),
  })
  .indexes([{ on: ["tenant_id", "scope", "day"], unique: true, where: "deleted_at IS NULL" }])
