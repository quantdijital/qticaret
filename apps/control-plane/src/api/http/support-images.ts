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
  res.setHeader("Cache-Control", "private, max-age=3600")
  res.status(200).end(image.data)
}

const tooLarge = () =>
  new MedusaError(MedusaError.Types.INVALID_DATA, "support.attachment_too_large")

/**
 * A staff upload's bytes (the route has no body parser): refused by its
 * declared length before a byte is read, and again as it comes, past the
 * file limit.
 */
export async function readSupportUpload(req: MedusaRequest): Promise<Buffer> {
  const declared = req.headers["content-length"]
  if (declared !== undefined && Number(declared) > SUPPORT_ATTACHMENT_MAX_BYTES) {
    req.resume()
    throw tooLarge()
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > SUPPORT_ATTACHMENT_MAX_BYTES) {
      throw tooLarge()
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}
