import { z } from "zod"

/**
 * Mailboxes on the shop's own domain (docs/27 §6.2, M7): `ahmet@shop.com`
 * as a real mailbox, read in the provider's web mail and on phones. The
 * control plane keeps them at a provider behind one interface (scenario
 * A: our Mailcow; B later: a reseller), the shop's panel asks through
 * signed calls (Ek C9). The package includes some mailboxes
 * (`mailboxes_included`); more are asked for one by one and approved by
 * staff (a monthly fee). A password goes one way only: typed by the owner
 * or made strong at random and shown once, never kept, never logged.
 * Data and schemas only; both sides read these.
 */

export const MAILBOX_PATHS = Object.freeze({
  /** GET: the shop's mailboxes view. POST: one change (`mailboxActionSchema`), answers the view. */
  mailboxes: "/tenant-api/v1/email/mailboxes",
})

/** A change's body at most (a local part, a name, a password). */
export const MAILBOX_MAX_BYTES = 2 * 1024

/** A mailbox's size when the platform sets none (docs/27 §6.2: 5 GB). */
export const MAILBOX_QUOTA_MB_DEFAULT = 5 * 1024
/** Messages a mailbox may send an hour when the platform sets none (a taken account's spam stays small). */
export const MAILBOX_SENDS_PER_HOUR_DEFAULT = 100
/** An extra mailbox's monthly price in kuruş when the platform sets none (docs/27 §1: 25 TL). */
export const MAILBOX_EXTRA_PRICE_DEFAULT = 2_500
/** The most extra mailboxes one request asks for. */
export const MAILBOX_ORDER_MAX = 10
/** The most mailboxes a shop may hold, whatever its package and requests say. */
export const MAILBOX_HARD_MAX = 100

/** A local part as a mailbox takes it: lower-case letters, digits, `.`, `_`, `-`. */
export const MAILBOX_LOCAL_PART = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/

/**
 * Local parts no mailbox takes: the mail system's own (RFC 2142) and the
 * forwarding's sender (docs/27 M6, `yonlendirme@`).
 */
export const MAILBOX_RESERVED_LOCAL_PARTS: readonly string[] = [
  "abuse",
  "hostmaster",
  "mailer-daemon",
  "postmaster",
  "root",
  "webmaster",
  "yonlendirme",
]

export const MAILBOX_PASSWORD_MIN = 12
export const MAILBOX_PASSWORD_MAX = 128

/** A password the owner types: long, with a letter and a digit, no spaces or control characters. */
export const mailboxPasswordSchema = z
  .string()
  .min(MAILBOX_PASSWORD_MIN)
  .max(MAILBOX_PASSWORD_MAX)
  .regex(/^[\x21-\x7e]+$/, "printable ascii only")
  .regex(/[A-Za-z]/, "a letter")
  .regex(/\d/, "a digit")

/**
 * The domain's MX as last read: `ours` (the mailbox server alone),
 * `forwarding` (the platform's forwarding receives it: mailboxes cannot be
 * on), `missing` (none yet: the card shows the record), `other` (another
 * provider: the owner's call to move it), `unknown` (DNS did not answer).
 */
export const MAILBOX_MX_STATES = ["ours", "forwarding", "missing", "other", "unknown"] as const
export type MailboxMxState = (typeof MAILBOX_MX_STATES)[number]

export const MAILBOX_STATUSES = ["creating", "active", "suspended"] as const
export type MailboxStatus = (typeof MAILBOX_STATUSES)[number]

/**
 * Why a mailbox is `suspended` (docs/27 M7): its shop is not served
 * (`tenant`: back when the shop is), the shop's allowance went below its
 * mailboxes (`over_quota`: the newest past it, back when the allowance
 * grows), or staff stopped it (`staff`: only staff let it go again).
 */
export const MAILBOX_SUSPEND_REASONS = ["tenant", "over_quota", "staff"] as const
export type MailboxSuspendReason = (typeof MAILBOX_SUSPEND_REASONS)[number]

export const MAILBOX_ORDER_STATUSES = ["pending", "paid", "cancelled"] as const

const id = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_]+$/)

/** null: the platform makes a strong one and answers it once. */
const password = mailboxPasswordSchema.nullable()

export const mailboxActionSchema = z.discriminatedUnion("action", [
  /** Mailboxes turned on for the shop's domain (the provider takes the domain). */
  z.strictObject({ action: z.literal("enable") }),
  /** The domain's MX read again ("Doğrula"). */
  z.strictObject({ action: z.literal("check") }),
  /** Mailboxes turned off: only with none left (the provider lets the domain go). */
  z.strictObject({ action: z.literal("disable") }),
  z.strictObject({
    action: z.literal("create"),
    local_part: z.string().regex(MAILBOX_LOCAL_PART),
    /** The person's name as mail shows it; kept at the provider only. */
    name: z
      .string()
      .max(80)
      .regex(/^[^\p{Cc}<>"]*$/u),
    password,
  }),
  z.strictObject({ action: z.literal("reset_password"), mailbox_id: id, password }),
  z.strictObject({ action: z.literal("delete"), mailbox_id: id }),
  /** More mailboxes asked for (staff approve them; a monthly fee each). */
  z.strictObject({
    action: z.literal("order"),
    count: z.int().min(1).max(MAILBOX_ORDER_MAX),
    requested_by: z.string().max(64).nullable(),
  }),
])
export type MailboxAction = z.infer<typeof mailboxActionSchema>

/** What a mailbox DNS record is for. */
export const MAILBOX_DNS_PURPOSES = [
  "mx",
  "spf",
  "dkim",
  "dmarc",
  "autoconfig",
  "autodiscover",
] as const

export const mailboxDnsRecordSchema = z.object({
  type: z.enum(["CNAME", "MX", "TXT"]),
  name: z.string().min(1).max(253),
  value: z.string().min(1).max(2_000),
  purpose: z.enum(MAILBOX_DNS_PURPOSES),
})
export type MailboxDnsRecord = z.infer<typeof mailboxDnsRecordSchema>

const count = z.int().min(0).max(10_000)

type ObjectMaker = typeof z.strictObject
const CLOSED: ObjectMaker = z.strictObject
// The shop reads open: a field the platform adds later is dropped, not refused
const OPEN = z.object as unknown as ObjectMaker

const viewOf = (object: ObjectMaker) =>
  object({
    /** The shop's domain (its verified sender's); null: no sender yet. */
    domain: z.string().max(253).nullable(),
    sender_ready: z.boolean(),
    enabled: z.boolean(),
    mx_state: z.enum(MAILBOX_MX_STATES),
    /** The shop's forwarding is on (docs/27 M6): mailboxes cannot be turned on beside it. */
    forwarding_on: z.boolean(),
    dns_records: z.array(mailboxDnsRecordSchema).max(12),
    /** One click to the provider's web mail; null when it has none. */
    webmail_url: z.url().max(500).nullable(),
    included: count,
    extra: count,
    used: count,
    quota_mb: count.max(1_048_576),
    sends_per_hour: count,
    /** An extra mailbox's monthly price, kuruş. */
    extra_price: count.max(10_000_000),
    pending_order: object({ count, requested_at: z.iso.datetime() }).nullable(),
    mailboxes: z
      .array(
        object({
          id,
          address: z.string().max(254),
          status: z.enum(MAILBOX_STATUSES),
          /** Set while `suspended` (an older control plane leaves it out). */
          suspended_reason: z.enum(MAILBOX_SUSPEND_REASONS).nullable().optional(),
          quota_mb: count.max(1_048_576),
          /** null: the provider did not say just now. */
          used_mb: count.max(1_048_576).nullable(),
          created_at: z.iso.datetime(),
        })
      )
      .max(MAILBOX_HARD_MAX),
  })

export const mailboxViewSchema = viewOf(CLOSED)
export const mailboxViewReadSchema = viewOf(OPEN)
export type MailboxView = z.infer<typeof mailboxViewSchema>

/** A change's answer: the view, and a password made by the platform (shown once, never again). */
export const mailboxChangeAnswerSchema = CLOSED({
  view: mailboxViewSchema,
  password_once: z.string().min(MAILBOX_PASSWORD_MIN).max(MAILBOX_PASSWORD_MAX).nullable(),
})
export const mailboxChangeAnswerReadSchema = OPEN({
  view: mailboxViewReadSchema,
  password_once: z.string().min(MAILBOX_PASSWORD_MIN).max(MAILBOX_PASSWORD_MAX).nullable(),
})
export type MailboxChangeAnswer = z.infer<typeof mailboxChangeAnswerSchema>

/** A change refused, by key: the shop's panel says why. */
export const MAILBOX_REFUSALS = Object.freeze({
  invalid: { status: 400, message: "mailbox.invalid" },
  unavailable: { status: 503, message: "mailbox.unavailable" },
  sender_not_ready: { status: 409, message: "mailbox.sender_not_ready" },
  forwarding_on: { status: 409, message: "mailbox.forwarding_on" },
  mx_forwarding: { status: 409, message: "mailbox.mx_forwarding" },
  not_enabled: { status: 409, message: "mailbox.not_enabled" },
  not_empty: { status: 409, message: "mailbox.not_empty" },
  limit_reached: { status: 409, message: "mailbox.limit_reached" },
  taken: { status: 409, message: "mailbox.taken" },
  reserved: { status: 409, message: "mailbox.reserved" },
  not_found: { status: 404, message: "mailbox.not_found" },
  order_pending: { status: 409, message: "mailbox.order_pending" },
  weak_password: { status: 400, message: "mailbox.weak_password" },
  provider_failed: { status: 502, message: "mailbox.provider_failed" },
} as const)
export type MailboxRefusal = keyof typeof MAILBOX_REFUSALS
