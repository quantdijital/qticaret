import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { appearanceIn } from "../../../../../../workflows/modules"
import { paramOf } from "../../../tenants/params"

// The sign-in page shows the logo and the tab its icon before anyone has signed in
export const AUTHENTICATE = false

/**
 * GET /admin/cp/appearance/images/:id (no session; adr/0061 Ek
 * 2026-12-10): a logo's or the site icon's bytes, as kept (JPEG, PNG or
 * WebP, decided by its bytes and drawn again when uploaded). Never sniffed
 * into anything else, sandboxed should it be opened as a document, for
 * this origin's pages only. An image never changes (a new one is a new
 * id), so a browser keeps it.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const image = await appearanceIn(req.scope).imageData(paramOf(req, "id"))
  if (!image) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "errors.not_found")
  }
  const extension = image.mime_type.slice("image/".length)
  res.setHeader("Content-Type", image.mime_type)
  res.setHeader("Content-Length", String(image.data.length))
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Content-Disposition", `inline; filename="${image.id}.${extension}"`)
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox")
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin")
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable")
  res.status(200).end(image.data)
}
