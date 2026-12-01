import { z } from "zod"
import {
  SUPPORT_ATTACHMENTS_PER_MESSAGE,
  SUPPORT_ATTACHMENT_REFUSALS,
  supportAttachmentIdsSchema,
  supportAttachmentOf,
} from "./support-attachments"

/**
 * The support desk between a shop and the platform (adr/0061 Ek "Destek
 * talepleri", 2026-11-30): a shop's owner opens a request in its panel, the
 * platform's staff answer it in the control plane. The requests live in
 * the control plane; the shop reaches them over its signed API (Ek C9),
 * its own only: the shop is the signature's, never a field of a body.
 * Plain text only, both ways; whoever draws it escapes it. Data and
 * schemas only; the control plane and the shop both read these.
 *
 * Not the "Destek erişimi" session (support-grant.ts): that one lets staff
 * into the panel; this one is a conversation, and a support session can
 * neither open nor read it.
 */

export const SUPPORT_DESK_PATHS = Object.freeze({
  /** GET: the shop's own requests, newest first; POST: a new request with its first message. */
  requests: "/tenant-api/v1/support/requests",
  /** GET `?id=`: one request and its messages (staff's internal notes never in it). */
  thread: "/tenant-api/v1/support/thread",
  /** POST: the shop's answer on a request. */
  messages: "/tenant-api/v1/support/messages",
  /** POST: the shop has read the request's staff answers. */
  read: "/tenant-api/v1/support/read",
  /** POST: the shop closes or reopens a request. */
  status: "/tenant-api/v1/support/status",
  /** POST: one image, its bytes as the body; answers a pending attachment (support-attachments.ts). */
  attachments: "/tenant-api/v1/support/attachments",
  /** GET `?request_id=&id=`: one image of a public message on one of the shop's own requests. */
  attachment: "/tenant-api/v1/support/attachment",
})

/** Ödeme, Kargo, Tasarım, Fatura, Teknik, Diğer. */
export const SUPPORT_CATEGORIES = [
  "payment",
  "shipping",
  "design",
  "invoice",
  "technical",
  "other",
] as const
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number]

/**
 * Where a request stands: the platform owes an answer (new, or the shop
 * wrote last), the shop does (staff answered last), or it is closed.
 */
export const SUPPORT_STATES = ["waiting_staff", "waiting_shop", "closed"] as const
export type SupportState = (typeof SUPPORT_STATES)[number]

export const SUPPORT_SUBJECT_MAX = 120
export const SUPPORT_BODY_MAX = 5000
export const SUPPORT_AUTHOR_NAME_MAX = 100
/** Messages on one request, internal notes counted; past it a new request is opened. */
export const SUPPORT_THREAD_MAX = 100
/** The newest requests a shop's list shows. */
export const SUPPORT_LIST_MAX = 100
/** Requests a shop may have open at once. */
export const SUPPORT_OPEN_MAX = 20
/** Requests a shop may open in a day (Istanbul). */
export const SUPPORT_DAILY_MAX = 10
/** A signed request's body: one message and its author, with room for escapes. */
export const SUPPORT_DESK_MAX_BYTES = 32 * 1024
/** A thread's answer as the shop reads it: a full thread of long messages. */
export const SUPPORT_THREAD_ANSWER_MAX_BYTES = 2 * 1024 * 1024
/** A list's answer as the shop reads it. */
export const SUPPORT_LIST_ANSWER_MAX_BYTES = 128 * 1024

// Control and invisible format characters refused; the emoji joiner (U+200D) kept
const LINE = /^(?:(?![\p{Cc}\p{Cf}\u2028\u2029])[\s\S]|\u200d)*$/u
// A message's text: lines and tabs as well
const TEXT = /^(?:(?![\p{Cc}\p{Cf}\u2028\u2029])[\s\S]|\u200d|\n|\t)*$/u

const notBlank = (value: string) => value.trim().length > 0

/** One plain line (a subject, a name): no control character, not blank. */
export const supportLine = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(LINE, "must be plain text on one line")
    .refine(notBlank, "must not be blank")

/** A message's plain text: lines allowed, no other control character, not blank. */
export const supportText = z
  .string()
  .min(1)
  .max(SUPPORT_BODY_MAX)
  .regex(TEXT, "must be plain text")
  .refine(notBlank, "must not be blank")

const id = z.string().regex(/^[A-Za-z0-9_]{1,64}$/, "must be an id")
const count = z.int().min(0).max(2_147_483_647)

/** Who wrote on the shop's side: its user's id and the name staff see. */
export const supportAuthorSchema = z.strictObject({
  id: z.string().regex(/^user_[A-Za-z0-9]{1,60}$/, "must be a user id"),
  name: supportLine(SUPPORT_AUTHOR_NAME_MAX),
})
export type SupportAuthor = z.infer<typeof supportAuthorSchema>

export const supportCreateRequestSchema = z.strictObject({
  subject: supportLine(SUPPORT_SUBJECT_MAX),
  category: z.enum(SUPPORT_CATEGORIES),
  body: supportText,
  author: supportAuthorSchema,
  /** The shop's own pending uploads the first message carries. */
  attachment_ids: supportAttachmentIdsSchema.optional(),
})
export type SupportCreateRequest = z.infer<typeof supportCreateRequestSchema>

export const supportPostMessageSchema = z.strictObject({
  request_id: id,
  body: supportText,
  author: supportAuthorSchema,
  attachment_ids: supportAttachmentIdsSchema.optional(),
})
export type SupportPostMessage = z.infer<typeof supportPostMessageSchema>

export const supportReadSchema = z.strictObject({ request_id: id })
export type SupportRead = z.infer<typeof supportReadSchema>

export const supportStatusSchema = z.strictObject({
  request_id: id,
  action: z.enum(["close", "reopen"]),
  author: supportAuthorSchema,
})
export type SupportStatus = z.infer<typeof supportStatusSchema>

/** `?id=` of a thread's read. */
export const supportThreadQuerySchema = z.strictObject({ id })

type ObjectMaker = typeof z.strictObject
const CLOSED: ObjectMaker = z.strictObject
// The shop reads open: a field the platform adds later is dropped, not refused
const OPEN = z.object as unknown as ObjectMaker

const summaryOf = (object: ObjectMaker) =>
  object({
    id,
    /** The platform's running number, "Talep #12". */
    number: z.int().min(1).max(2_147_483_647),
    subject: supportLine(SUPPORT_SUBJECT_MAX),
    category: z.enum(SUPPORT_CATEGORIES),
    state: z.enum(SUPPORT_STATES),
    created_at: z.iso.datetime(),
    last_message_at: z.iso.datetime(),
    /** Staff answers the shop has not read. */
    unread: count,
  })

const messageOf = (object: ObjectMaker) =>
  object({
    id,
    from: z.enum(["shop", "staff"]),
    /** The shop user's name, or the staff member's. */
    author_name: supportLine(SUPPORT_AUTHOR_NAME_MAX),
    body: supportText,
    created_at: z.iso.datetime(),
    /** Its images (an older control plane sends none). */
    attachments: z
      .array(supportAttachmentOf(object))
      .max(SUPPORT_ATTACHMENTS_PER_MESSAGE)
      .optional(),
  })

const listOf = (object: ObjectMaker) =>
  object({
    requests: z.array(summaryOf(object)).max(SUPPORT_LIST_MAX),
    /** Staff answers unread on all the shop's requests (the bell's count). */
    unread_total: count,
  })

const threadOf = (object: ObjectMaker) =>
  object({
    request: summaryOf(object),
    messages: z.array(messageOf(object)).max(SUPPORT_THREAD_MAX),
  })

const oneOf = (object: ObjectMaker) => object({ request: summaryOf(object) })

export const supportSummarySchema = summaryOf(CLOSED)
export type SupportSummary = z.infer<typeof supportSummarySchema>
export const supportMessageSchema = messageOf(CLOSED)
export type SupportMessage = z.infer<typeof supportMessageSchema>

export const supportListResponseSchema = listOf(CLOSED)
export const supportListResponseReadSchema = listOf(OPEN)
export type SupportListResponse = z.infer<typeof supportListResponseSchema>

export const supportThreadResponseSchema = threadOf(CLOSED)
export const supportThreadResponseReadSchema = threadOf(OPEN)
export type SupportThreadResponse = z.infer<typeof supportThreadResponseSchema>

/** A create's, a message's, a read's and a status change's answer: the request as it now is. */
export const supportOneResponseSchema = oneOf(CLOSED)
export const supportOneResponseReadSchema = oneOf(OPEN)
export type SupportOneResponse = z.infer<typeof supportOneResponseSchema>

/**
 * The control plane's refusals a shop tells its user about (`message`),
 * each a 4xx; any other answer is "unavailable".
 */
export const SUPPORT_DESK_REFUSALS = [
  "support.request_unknown",
  "support.thread_full",
  "support.too_many_open",
  "support.daily_limit",
  "support.closed",
  "support.invalid",
  ...SUPPORT_ATTACHMENT_REFUSALS,
] as const
export type SupportDeskRefusal = (typeof SUPPORT_DESK_REFUSALS)[number]

/** A request's state from what it holds. */
export function supportStateOf(request: {
  status: "open" | "closed"
  last_public_from: "shop" | "staff"
}): SupportState {
  if (request.status === "closed") {
    return "closed"
  }
  return request.last_public_from === "staff" ? "waiting_shop" : "waiting_staff"
}
