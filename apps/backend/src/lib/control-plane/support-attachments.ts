import {
  SUPPORT_ATTACHMENT_STORED_MAX_BYTES,
  SUPPORT_DESK_PATHS,
  SUPPORT_IMAGE_TYPES,
  SUPPORT_LIST_ANSWER_MAX_BYTES,
  sniffSupportImage,
  supportAttachmentIdSchema,
  supportUploadResponseReadSchema,
} from "@qticaret/types/control-plane"
import type { SupportImageType, SupportUploadResponse } from "@qticaret/types/control-plane"
import { logger } from "../logging"
import { readCapped, readCappedBytes } from "./read-capped"
import { call, refusalIn, signedFetch } from "./support-desk"
import type { SupportDeskOptions, SupportDeskResult } from "./support-desk"

/**
 * The shop's images on its support requests (adr/0061 Ek "Destek
 * talepleri", 2026-12-01), over the same signed channel: an upload is the
 * image's bytes as the body (signed as they are), its answer the pending
 * attachment; a read is one image of one of the shop's own requests, its
 * bytes capped and checked again here (the type the control plane names
 * must be one of three, and the bytes must be that type).
 */

const REQUEST_ID = /^[A-Za-z0-9_]{1,64}$/

const invalid = { kind: "refused", key: "support.invalid" } as const

/** One image (already checked by its bytes here) sent to the control plane as pending. */
export const uploadSupportAttachment = (
  bytes: Buffer,
  options: SupportDeskOptions = {}
): Promise<SupportDeskResult<SupportUploadResponse>> =>
  call(
    {
      method: "POST",
      path: SUPPORT_DESK_PATHS.attachments,
      body: bytes,
      contentType: "application/octet-stream",
      maxBytes: SUPPORT_LIST_ANSWER_MAX_BYTES,
    },
    supportUploadResponseReadSchema,
    options
  )

export interface SupportImage {
  mimeType: SupportImageType
  data: Buffer
}

const IMAGE_TYPES: ReadonlySet<string> = new Set(SUPPORT_IMAGE_TYPES)

/**
 * One image of a public message on one of the shop's own requests, or
 * `support.attachment_unknown` (another shop's, a note's, a pending one:
 * the control plane's 404). An answer that is not one of the three types,
 * or whose bytes are another type than it says, is `unavailable`.
 */
export async function readSupportAttachment(
  requestId: string,
  id: string,
  options: SupportDeskOptions = {}
): Promise<SupportDeskResult<SupportImage>> {
  if (!REQUEST_ID.test(requestId) || !supportAttachmentIdSchema.safeParse(id).success) {
    return invalid
  }
  const response = await signedFetch(
    {
      method: "GET",
      path: `${SUPPORT_DESK_PATHS.attachment}?request_id=${requestId}&id=${id}`,
      body: "",
    },
    options
  )
  if ("kind" in response) {
    return response
  }
  if (response.status !== 200) {
    const text = (await readCapped(response, SUPPORT_LIST_ANSWER_MAX_BYTES).catch(() => null)) ?? ""
    if (response.status === 404) {
      return { kind: "refused", key: "support.attachment_unknown" }
    }
    const key = refusalIn(response.status, text)
    if (key !== null) {
      return { kind: "refused", key }
    }
    logger.warn({ event: "support_desk.image_refused", status: response.status })
    return { kind: "unavailable", code: `http_${String(response.status)}` }
  }
  const declared = (response.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? ""
  const data = await readCappedBytes(response, SUPPORT_ATTACHMENT_STORED_MAX_BYTES).catch(
    () => null
  )
  if (data === null) {
    return { kind: "unavailable", code: "answer_too_large" }
  }
  if (!IMAGE_TYPES.has(declared) || sniffSupportImage(data) !== declared) {
    logger.warn({ event: "support_desk.image_refused", reason: "type" })
    return { kind: "unavailable", code: "answer_type" }
  }
  return { kind: "ok", value: { mimeType: declared, data } }
}
