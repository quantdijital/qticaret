import { z } from "zod"

/**
 * The control plane's e-mail relay (adr/0090 §3, docs/27 M1): a shop sends
 * its e-mail through the control plane, which sends it with Amazon SES under
 * the shop's own SES tenant. The shop signs the request (Ek C9) and never
 * holds an AWS key. Data and schemas only; both sides read these.
 */

export const EMAIL_RELAY_PATHS = Object.freeze({
  /** POST: one e-mail to one recipient. */
  send: "/tenant-api/v1/email/send",
  /** GET: the shop's sending domain and the DNS records it needs. */
  sender: "/tenant-api/v1/email/sender",
})

/** The two SES configuration sets every tenant shares (adr/0090 §2). */
export const EMAIL_STREAMS = ["transactional", "marketing"] as const
export type EmailStream = (typeof EMAIL_STREAMS)[number]

/** A rendered e-mail's html and text together, at most (SES itself takes 40 MB; ours are small). */
export const EMAIL_RELAY_CONTENT_MAX_BYTES = 512 * 1024
/** The request's body at most: the content plus its envelope. */
export const EMAIL_RELAY_MAX_BYTES = EMAIL_RELAY_CONTENT_MAX_BYTES + 8 * 1024

const encoder = new TextEncoder()
const utf8Bytes = (value: string): number => encoder.encode(value).byteLength

const address = z.email().max(254)

/** A header value on one line (the unsubscribe pair, RFC 8058). */
const headerValue = z
  .string()
  .min(1)
  .max(2000)
  .regex(/^[^\r\n]*$/)

export const emailRelayRequestSchema = z
  .object({
    /** The shop's own key for this message: the same key sends once. */
    idempotency_key: z
      .string()
      .min(1)
      .max(200)
      .regex(/^[A-Za-z0-9_.:@-]+$/),
    stream: z.enum(EMAIL_STREAMS),
    from: z.strictObject({ email: address, name: z.string().max(200) }),
    to: address,
    reply_to: address.nullable(),
    subject: z.string().min(1).max(998),
    html: z.string().min(1),
    text: z.string(),
    /** Our template's name, kept as a message tag. */
    template: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/),
    list_unsubscribe: z
      .strictObject({
        "List-Unsubscribe": headerValue,
        "List-Unsubscribe-Post": z.literal("List-Unsubscribe=One-Click"),
      })
      .nullable(),
  })
  .strict()
  .refine((body) => utf8Bytes(body.html) + utf8Bytes(body.text) <= EMAIL_RELAY_CONTENT_MAX_BYTES, {
    message: "content too large",
    path: ["html"],
  })

export type EmailRelayRequest = z.infer<typeof emailRelayRequestSchema>

/**
 * The shop's commercial templates as their tags (`marketing.campaign` →
 * `marketing_campaign`): the relay refuses them on the `transactional`
 * stream (`invalid`), so a marketing message cannot pass for one and skip
 * its credit. A template not listed goes on the stream the shop names.
 */
export const EMAIL_MARKETING_TEMPLATES: readonly string[] = Object.freeze([
  "marketing_announcement",
  "marketing_campaign",
  "cart_reminder",
  // docs/27 M4: the ready-made marketing automations
  "automation_welcome",
  "automation_review_request",
  "automation_winback",
  "automation_price_drop",
])

/**
 * The shop's transactional templates as their tags (security review
 * DÜŞÜK-1): the only ones the relay sends on the `transactional` stream.
 * Any other template the shop calls transactional goes as `marketing` (its
 * credit, its warm-up): the list is an allow list, not a deny list. The
 * backend's unit test holds it equal to its non-commercial templates.
 */
export const EMAIL_TRANSACTIONAL_TEMPLATES: readonly string[] = Object.freeze([
  "order_placed",
  "order_access_link",
  "order_shipped",
  "order_delivered",
  "order_invoiced",
  "order_note",
  "booking_confirmed",
  "booking_reminder",
  "booking_cancelled",
  "booking_departure_cancelled",
  "return_requested",
  "return_approved",
  "return_refunded",
  "return_refused",
  "return_canceled",
  "account_password_reset",
  "account_verify_email",
  "account_migration_invite",
  "account_migration_invite_sign_in",
  "payment_failed",
  "gift_card_issued",
  "consent_confirm",
  "stock_alert_confirm",
  "stock_back_in_stock",
  "staff_new_order",
  "staff_bank_transfer",
  "staff_low_stock",
  "staff_stock_short",
  "staff_payment_issue",
  "staff_marketplace_issues",
  "staff_smtp_rejections",
  "staff_seo_digest",
  "staff_summary",
  "staff_contact_message",
  "staff_invite",
  "staff_password_reset",
  "staff_mfa_changed",
  "staff_support_access",
  "staff_support_reply",
  "staff_ai_credits",
  "staff_email_confirm",
  "staff_account_changed",
  "staff_sign_in_locked",
  "payment_link_sent",
])

/** Sent (or sent already under this key): SES's message id. */
export const emailRelayResponseSchema = z.object({ message_id: z.string().min(1).max(200) })

/**
 * Why the relay refuses a message, by key. `suppressed`: the recipient
 * bounced or complained at this shop (the shop suppresses it too);
 * `domain_not_allowed`: the sender's domain is not the shop's verified one;
 * `sender_not_ready`: none provisioned or verified yet; `paused`: SES paused
 * the shop's tenant; `daily_cap`: the shop's day is used up; `in_flight`:
 * the same key is being sent right now; `unavailable_tenant`: the shop is
 * suspended, closing or closed (or unknown); `credits_exhausted`: a
 * marketing message and the shop's marketing credits are spent (docs/27
 * M2; transactional never hears it); `warmup_cap`: a new shop's marketing
 * day under its warm-up is used up (docs/27 M1; transactional never hears
 * it); `uncertain`: SES's answer to this key's send never came, so it may
 * have gone and is never sent again. The first two, `invalid`,
 * `unavailable_tenant`, `credits_exhausted` and `uncertain` are final;
 * the rest are tried again later (`daily_cap` and `warmup_cap` the next day).
 *
 * The stream (`transactional`/`marketing`) and `reply_to` are the shop's
 * own choice: the relay sends what the shop's backend says (its outbox
 * marks commercial messages `marketing`); the configuration set follows it.
 * A known commercial template (`EMAIL_MARKETING_TEMPLATES`) on the
 * `transactional` stream is refused `invalid`.
 */
export const EMAIL_RELAY_REFUSALS = Object.freeze({
  invalid: { status: 400, message: "email_relay.invalid" },
  domain_not_allowed: { status: 403, message: "email_relay.domain_not_allowed" },
  suppressed: { status: 409, message: "email_relay.suppressed" },
  sender_not_ready: { status: 409, message: "email_relay.sender_not_ready" },
  paused: { status: 423, message: "email_relay.paused" },
  in_flight: { status: 409, message: "email_relay.in_flight" },
  daily_cap: { status: 429, message: "email_relay.daily_cap" },
  unavailable: { status: 503, message: "email_relay.unavailable" },
  unavailable_tenant: { status: 403, message: "email_relay.unavailable_tenant" },
  credits_exhausted: { status: 402, message: "email_relay.credits_exhausted" },
  warmup_cap: { status: 429, message: "email_relay.warmup_cap" },
  uncertain: { status: 409, message: "email_relay.uncertain" },
} as const)

export type EmailRelayRefusal = keyof typeof EMAIL_RELAY_REFUSALS

/** Refusals that never succeed on a retry: the shop's outbox gives the message up. */
export const EMAIL_RELAY_FINAL_REFUSALS: readonly EmailRelayRefusal[] = [
  "invalid",
  "domain_not_allowed",
  "suppressed",
  "unavailable_tenant",
  "credits_exhausted",
  "uncertain",
]

/** Refusals of a used-up day: the shop's outbox tries again on the next UTC day. */
export const EMAIL_RELAY_DAY_REFUSALS: readonly EmailRelayRefusal[] = ["daily_cap", "warmup_cap"]

export const EMAIL_DNS_RECORD_TYPES = ["CNAME", "MX", "TXT"] as const

export const emailDnsRecordSchema = z.object({
  type: z.enum(EMAIL_DNS_RECORD_TYPES),
  name: z.string().min(1).max(253),
  value: z.string().min(1).max(500),
  /**
   * What the record is for: DKIM, the MAIL FROM domain's MX and SPF, DMARC;
   * `inbound_mx` the domain's own MX to SES's inbound endpoint, shown by
   * the forwarding card only (docs/27 M6: never on a domain with mailboxes elsewhere).
   */
  purpose: z.enum(["dkim", "mail_from_mx", "mail_from_spf", "dmarc", "inbound_mx"]),
})

export type EmailDnsRecord = z.infer<typeof emailDnsRecordSchema>

export const EMAIL_SENDER_STATUSES = ["pending_dns", "verified", "paused", "failed"] as const

export const emailSenderViewSchema = z.object({
  sender: z
    .object({
      domain: z.string().min(1).max(253),
      status: z.enum(EMAIL_SENDER_STATUSES),
      records: z.array(emailDnsRecordSchema).max(10),
    })
    .nullable(),
})

export type EmailSenderView = z.infer<typeof emailSenderViewSchema>
