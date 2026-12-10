import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { SUPPORT_ATTACHMENT_MAX_BYTES } from "@qticaret/types/control-plane"
import type { AttachmentData } from "../../modules/support-desk/attachments"

/**
 * A support image's bytes as an answer (adr/0061 Ek "Destek talepleri",
 * 2026-12-01), to whoever the route found may see it: its type as stored
 * (one of three image types, decided by its bytes when it was kept),
 * never sniffed into anything else, saved rather than opened when opened
 * on its own, kept only in the reader's own browser, and sandboxed should
 * it ever be drawn as a document.
 */
export function sendSupportImage(res: MedusaResponse, image: AttachmentData): void {
  const extension = image.mime_type.slice("image/".length)
  res.setHeader("Content-Type", image.mime_type)
  res.setHeader("Content-Length", String(image.data.length))
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Content-Disposition", `attachment; filename="${image.id}.${extension}"`)
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox")
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin")
  // Security review I5: revalidated every time (an image never changes: its id is its tag)
  res.setHeader("Cache-Control", "private, no-cache")
  res.setHeader("ETag", `"${image.id}"`)
  res.status(200).end(image.data)
}

// Security review L3: a staff upload's body within 30 seconds, or its connection goes
const UPLOAD_TIMEOUT_MS = 30_000
const LENGTH = /^\d{1,15}$/

/** A staff member's support image (5 MB). */
export function readSupportUpload(req: MedusaRequest, res: MedusaResponse): Promise<Buffer> {
  return readStaffUpload(req, res, {
    maxBytes: SUPPORT_ATTACHMENT_MAX_BYTES,
    tooLarge: "support.attachment_too_large",
  })
}

/**
 * A staff upload's bytes (the route has no body parser): a declared length
 * required and held to the file limit before a byte is read; read within
 * 30 seconds; cut, its connection closed, past the limit as it comes.
 */
export async function readStaffUpload(
  req: MedusaRequest,
  res: MedusaResponse,
  limit: { maxBytes: number; tooLarge: string }
): Promise<Buffer> {
  const tooLarge = () => new MedusaError(MedusaError.Types.INVALID_DATA, limit.tooLarge)
  const declared = req.headers["content-length"] ?? ""
  if (!LENGTH.test(declared) || Number(declared) > limit.maxBytes) {
    res.setHeader("Connection", "close")
    req.resume()
    throw tooLarge()
  }
  const timer = setTimeout(() => {
    req.destroy()
  }, UPLOAD_TIMEOUT_MS)
  timer.unref()
  const chunks: Buffer[] = []
  let size = 0
  try {
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length
      if (size > limit.maxBytes) {
        res.setHeader("Connection", "close")
        req.resume()
        throw tooLarge()
      }
      chunks.push(chunk)
    }
  } finally {
    clearTimeout(timer)
  }
  return Buffer.concat(chunks, size)
}
