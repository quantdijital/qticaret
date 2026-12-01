import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SUPPORT_ATTACHMENT_MAX_BYTES, sniffSupportImage } from "@qticaret/types/control-plane"
import { ValidationError, isValidationError } from "../../../../lib/errors"
import { uploadSupportAttachmentWorkflow } from "../../../../workflows/support-desk"
import { readRawBody } from "../../../http/raw-body"

/**
 * POST /admin/support-requests/attachments (the owner's; adr/0061 Ek
 * "Destek talepleri", 2026-12-01): one image for the owner's next support
 * message, its bytes as the body (no body parser: refused past 5 MB by its
 * declared length before a byte is read, and as it comes). JPEG, PNG or
 * WebP by its bytes, never by its name or type; the control plane checks
 * it again and keeps it re-encoded. Answers the pending attachment, for
 * the message's `attachment_ids`.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  let bytes: Buffer
  try {
    bytes = await readRawBody(req, SUPPORT_ATTACHMENT_MAX_BYTES)
  } catch (error) {
    throw isValidationError(error) ? new ValidationError("support.attachment_too_large") : error
  }
  if (sniffSupportImage(bytes) === null) {
    throw new ValidationError("support.attachment_type")
  }
  const { result } = await uploadSupportAttachmentWorkflow(req.scope).run({
    input: { content: bytes.toString("base64") },
  })
  res.setHeader("Cache-Control", "no-store")
  res.status(201).json({ attachment: result })
}
