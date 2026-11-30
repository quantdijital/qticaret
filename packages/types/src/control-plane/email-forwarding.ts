import { z } from "zod"
import { emailDnsRecordSchema } from "./email-relay"

/**
 * Free forwarding of a shop's addresses (docs/27 §6.1, M6): `info@shop.com`
 * → the owner's own address, received by Amazon SES and sent on by the
 * control plane with the From rewritten ("Name via Shop <yonlendirme@shop.com>",
 * Reply-To the original sender, DKIM-signed by the shop's domain). The shop
 * signs every call (Ek C9); a target address is used only after the code
 * sent to it is typed back. Data and schemas only; both sides read these.
 */

export const EMAIL_FORWARDING_PATHS = Object.freeze({
  /** GET: the shop's forwarding view. POST: one change (`emailForwardingActionSchema`), answers the view. */
  forwarding: "/tenant-api/v1/email/forwarding",
})

/** A change's body at most (an address and an id). */
export const EMAIL_FORWARDING_MAX_BYTES = 2 * 1024

/** The local part that stands for every address of the domain (catch-all). */
export const EMAIL_FORWARD_CATCH_ALL = "*"
/** The local part our forwarded messages are sent from: never a route's own. */
export const EMAIL_FORWARD_FROM_LOCAL = "yonlendirme"
export const EMAIL_FORWARD_MAX_ROUTES = 20
export const EMAIL_FORWARD_MAX_TARGETS = 5

/** A local part as a route takes it: lower-case letters, digits, `.`, `_`, `+`, `-`. */
export const EMAIL_FORWARD_LOCAL_PART = /^[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?$/

/**
 * The domain's MX as last read: `ours` (SES's inbound endpoint alone),
 * `missing` (no MX yet: the card shows the record), `other` (mail goes to
 * another provider, Google, Zoho…: forwarding cannot be turned on),
 * `unknown` (DNS did not answer).
 */
export const EMAIL_FORWARD_MX_STATES = ["ours", "missing", "other", "unknown"] as const
export type EmailForwardMxState = (typeof EMAIL_FORWARD_MX_STATES)[number]

export const EMAIL_FORWARD_TARGET_STATUSES = ["pending", "verified"] as const

/**
 * Why a target was stopped for this shop (PR #582 review O-1): SES
 * bounced a forward or code e-mail to it for good, or its owner marked one
 * as spam. It goes back to `pending`: a new code verifies it again.
 */
export const EMAIL_FORWARD_STOP_REASONS = ["bounce", "complaint"] as const
export type EmailForwardStopReason = (typeof EMAIL_FORWARD_STOP_REASONS)[number]

/** Why forwarding was turned off for the shop by us (review O-2): too many complaints or bounces in a day. */
export const EMAIL_FORWARD_AUTO_OFF_REASONS = ["complaints", "bounces"] as const
export type EmailForwardAutoOffReason = (typeof EMAIL_FORWARD_AUTO_OFF_REASONS)[number]

const id = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_]+$/)

export const emailForwardingActionSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("set"),
    enabled: z.boolean(),
    /** A verified target every other address goes to; null: off (the default). */
    catch_all_target_id: id.nullable(),
  }),
  z.strictObject({ action: z.literal("add_target"), address: z.email().max(254) }),
  z.strictObject({
    action: z.literal("verify_target"),
    target_id: id,
    code: z.string().regex(/^\d{6}$/),
  }),
  z.strictObject({ action: z.literal("resend_code"), target_id: id }),
  z.strictObject({ action: z.literal("remove_target"), target_id: id }),
  z.strictObject({
    action: z.literal("add_route"),
    local_part: z.string().regex(EMAIL_FORWARD_LOCAL_PART),
    target_id: id,
  }),
  z.strictObject({ action: z.literal("remove_route"), route_id: id }),
])

export type EmailForwardingAction = z.infer<typeof emailForwardingActionSchema>

export const emailForwardingViewSchema = z.object({
  forwarding: z
    .object({
      domain: z.string().min(1).max(253),
      /** The shop's sending domain verified at SES: forwarding needs it (DKIM). */
      sender_ready: z.boolean(),
      mx: z.object({
        state: z.enum(EMAIL_FORWARD_MX_STATES),
        records: z.array(emailDnsRecordSchema).max(5),
      }),
      enabled: z.boolean(),
      /** Set while forwarding stays off because we turned it off (review O-2). */
      auto_off: z.enum(EMAIL_FORWARD_AUTO_OFF_REASONS).nullable().optional(),
      catch_all_target_id: z.string().nullable(),
      /** Masked (`o***@gmail.com`): the full address never leaves the control plane. */
      targets: z
        .array(
          z.object({
            id: z.string(),
            address_masked: z.string().max(260),
            status: z.enum(EMAIL_FORWARD_TARGET_STATUSES),
            /** Set while a stopped target waits for its new code (review O-1). */
            stopped: z.enum(EMAIL_FORWARD_STOP_REASONS).nullable().optional(),
          })
        )
        .max(EMAIL_FORWARD_MAX_TARGETS),
      routes: z
        .array(z.object({ id: z.string(), local_part: z.string(), target_id: z.string() }))
        .max(EMAIL_FORWARD_MAX_ROUTES),
      daily_cap: z.number().int().nonnegative(),
      forwarded_today: z.number().int().nonnegative(),
    })
    .nullable(),
})

export type EmailForwardingView = z.infer<typeof emailForwardingViewSchema>

/** Why a change is refused, by key (the shop's panel shows each in its own words). */
export const EMAIL_FORWARDING_REFUSALS = Object.freeze({
  invalid: { status: 400, message: "email_forwarding.invalid" },
  not_found: { status: 404, message: "email_forwarding.not_found" },
  sender_not_ready: { status: 409, message: "email_forwarding.sender_not_ready" },
  mx_other: { status: 409, message: "email_forwarding.mx_other" },
  mx_missing: { status: 409, message: "email_forwarding.mx_missing" },
  target_unverified: { status: 409, message: "email_forwarding.target_unverified" },
  target_on_domain: { status: 400, message: "email_forwarding.target_on_domain" },
  target_limit: { status: 409, message: "email_forwarding.target_limit" },
  target_exists: { status: 409, message: "email_forwarding.target_exists" },
  route_limit: { status: 409, message: "email_forwarding.route_limit" },
  route_exists: { status: 409, message: "email_forwarding.route_exists" },
  route_reserved: { status: 400, message: "email_forwarding.route_reserved" },
  code_invalid: { status: 400, message: "email_forwarding.code_invalid" },
  code_expired: { status: 409, message: "email_forwarding.code_expired" },
  code_attempts: { status: 429, message: "email_forwarding.code_attempts" },
  resend_wait: { status: 429, message: "email_forwarding.resend_wait" },
  code_limit: { status: 429, message: "email_forwarding.code_limit" },
  /** The shop's mailboxes are on (docs/27 M7): one domain, one receiver. */
  mailboxes_on: { status: 409, message: "email_forwarding.mailboxes_on" },
  unavailable: { status: 503, message: "email_forwarding.unavailable" },
} as const)

export type EmailForwardingRefusal = keyof typeof EMAIL_FORWARDING_REFUSALS
