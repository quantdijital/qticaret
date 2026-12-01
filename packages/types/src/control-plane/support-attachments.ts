import { z } from "zod"

/**
 * Images on support requests (adr/0061 Ek "Destek talepleri", 2026-12-01):
 * a shop's owner and the platform's staff attach screenshots to a new
 * request and to every reply (staff to an internal note too). JPEG, PNG
 * and WebP only, decided by the file's bytes on every server they pass,
 * never by its name or declared type; re-encoded by the control plane
 * before it keeps them (no EXIF, no GPS, nothing else the file carried),
 * kept privately with the request in the control plane's database and
 * served only to whoever may read that request. Data and schemas only.
 *
 * An image is uploaded first (its bytes as the body, one at a time) and
 * comes back as a pending attachment's id; the message that carries it
 * names that id. A pending one nobody sent is dropped after a day.
 */

/** The media types an attachment may be, and nothing else (SVG, GIF, HEIC refused). */
export const SUPPORT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const
export type SupportImageType = (typeof SUPPORT_IMAGE_TYPES)[number]

/** One file as sent, on both hops (the shop's backend and the control plane). */
export const SUPPORT_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024
/** One image as kept, after it was re-encoded (a PNG may grow a little). */
export const SUPPORT_ATTACHMENT_STORED_MAX_BYTES = 8 * 1024 * 1024
/** The longest side an image is kept at. */
export const SUPPORT_ATTACHMENT_MAX_SIDE = 2560
/** Images on one message. */
export const SUPPORT_ATTACHMENTS_PER_MESSAGE = 5
/** Images on one request, every message and note together. */
export const SUPPORT_ATTACHMENTS_PER_REQUEST = 30
/** Bytes kept for one request's images together. */
export const SUPPORT_ATTACHMENT_BYTES_PER_REQUEST = 60 * 1024 * 1024
/** Uploaded and not yet sent, one shop's (or one staff member's) at once. */
export const SUPPORT_PENDING_ATTACHMENTS_MAX = 20
/** How long an uploaded image waits for its message before it is dropped. */
export const SUPPORT_PENDING_ATTACHMENT_TTL_MS = 24 * 60 * 60 * 1000

/**
 * The control plane's refusals of an image, each a 4xx the shop's panel
 * puts into words: not one of the three types (by its bytes), too large,
 * more than a message takes, the request's room used up, an id that is
 * not one of the sender's own pending uploads, too many waiting uploads.
 */
export const SUPPORT_ATTACHMENT_REFUSALS = [
  "support.attachment_type",
  "support.attachment_too_large",
  "support.attachments_too_many",
  "support.attachments_full",
  "support.attachment_unknown",
  "support.attachments_pending_full",
] as const
export type SupportAttachmentRefusal = (typeof SUPPORT_ATTACHMENT_REFUSALS)[number]

export const supportAttachmentIdSchema = z
  .string()
  .regex(/^supatt_[A-Za-z0-9]{1,57}$/, "must be an attachment id")

/** The ids a message carries: its sender's own pending uploads, each once. */
export const supportAttachmentIdsSchema = z
  .array(supportAttachmentIdSchema)
  .max(SUPPORT_ATTACHMENTS_PER_MESSAGE)
  .refine((ids) => new Set(ids).size === ids.length, "must not repeat an id")

const side = z.int().min(1).max(SUPPORT_ATTACHMENT_MAX_SIDE)

/** An image as a thread lists it: never its bytes (those have a route of their own). */
export const supportAttachmentOf = (object: typeof z.strictObject) =>
  object({
    id: supportAttachmentIdSchema,
    mime_type: z.enum(SUPPORT_IMAGE_TYPES),
    width: side,
    height: side,
    size: z.int().min(1).max(SUPPORT_ATTACHMENT_STORED_MAX_BYTES),
  })

export const supportAttachmentSchema = supportAttachmentOf(z.strictObject)
export type SupportAttachment = z.infer<typeof supportAttachmentSchema>
// The shop reads open: a field the platform adds later is dropped, not refused
export const supportAttachmentReadSchema = supportAttachmentOf(
  z.object as unknown as typeof z.strictObject
)

/** An upload's answer: the pending attachment, to be named by the message that sends it. */
export const supportUploadResponseSchema = z.strictObject({ attachment: supportAttachmentSchema })
export const supportUploadResponseReadSchema = z.object({
  attachment: supportAttachmentReadSchema,
})
export type SupportUploadResponse = z.infer<typeof supportUploadResponseSchema>

/** `?request_id=&id=` of an image's read: the request it is on, and the image. */
export const supportAttachmentQuerySchema = z.strictObject({
  request_id: z.string().regex(/^[A-Za-z0-9_]{1,64}$/, "must be an id"),
  id: supportAttachmentIdSchema,
})

/** The image's type from its first bytes (JPEG, PNG, WebP), or null for anything else. */
export function sniffSupportImage(bytes: Uint8Array): SupportImageType | null {
  const at = (i: number) => bytes[i] ?? -1
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) {
    return "image/jpeg"
  }
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (png.every((byte, i) => at(i) === byte)) {
    return "image/png"
  }
  const ascii = (start: number) =>
    String.fromCharCode(at(start), at(start + 1), at(start + 2), at(start + 3))
  if (ascii(0) === "RIFF" && ascii(8) === "WEBP") {
    return "image/webp"
  }
  return null
}
