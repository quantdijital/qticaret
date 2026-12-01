import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { readSupportAttachment } from "../../../../../../lib/control-plane/support-attachments"
import { unwrap } from "../../../../../../lib/support-desk/shop"

/**
 * GET /admin/support-requests/:id/attachments/:attachment_id (the
 * owner's): one image of a public message on one of the shop's requests,
 * read from the control plane (the shop is the signature's: another
 * shop's image, a note's or a pending one is a 404). Served as the image
 * type its bytes are, never sniffed, saved rather than opened on its own,
 * kept only in the owner's browser.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const image = unwrap(
    await readSupportAttachment(req.params["id"] ?? "", req.params["attachment_id"] ?? ""),
    true
  )
  const extension = image.mimeType.slice("image/".length)
  res.setHeader("Content-Type", image.mimeType)
  res.setHeader("Content-Length", String(image.data.length))
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${req.params["attachment_id"] ?? "image"}.${extension}"`
  )
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox")
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin")
  // Revalidated every time (security review I5): the image's id is its tag
  res.setHeader("Cache-Control", "private, no-cache")
  res.setHeader("ETag", `"${req.params["attachment_id"] ?? ""}"`)
  res.status(200).end(image.data)
}
