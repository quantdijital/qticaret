import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import {
  CP_APPEARANCE_IMAGE_KINDS,
  CP_APPEARANCE_IMAGE_MAX_BYTES,
} from "@qticaret/types/control-plane"
import type { CpAppearanceImageKind } from "@qticaret/types/control-plane"
import { uploadAppearanceImageWorkflow } from "../../../../../../workflows/appearance/appearance"
import { noteAuditChanges, noteAuditResource } from "../../../../../http/audit"
import { readStaffUpload } from "../../../../../http/support-images"
import { actorOf } from "../../../tenants/params"

const isKind = (value: unknown): value is CpAppearanceImageKind =>
  (CP_APPEARANCE_IMAGE_KINDS as readonly unknown[]).includes(value)

/**
 * POST /admin/cp/appearance/uploads/:kind (the owner; adr/0061 Ek
 * 2026-12-10): a light or dark logo, or the site icon, its bytes as the
 * body (no body parser; 2 MB, by its length before a byte is read).
 * Checked by its bytes (JPEG, PNG, WebP; SVG refused), drawn again
 * without metadata and kept, not yet chosen: the look names it when saved.
 * 400 `cp.appearance_image_type` / `…_too_large`, 409
 * `cp.appearance_images_pending_full`.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const kind = req.params["kind"]
  if (!isKind(kind)) {
    res.setHeader("Connection", "close")
    req.resume()
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "errors.not_found")
  }
  const bytes = await readStaffUpload(req, res, {
    maxBytes: CP_APPEARANCE_IMAGE_MAX_BYTES,
    tooLarge: "cp.appearance_image_too_large",
  })
  const { result } = await uploadAppearanceImageWorkflow(req.scope).run({
    input: { kind, actor: actorOf(req), content: bytes.toString("base64"), now: new Date() },
  })
  noteAuditResource(req, result.id)
  noteAuditChanges(req, { kind, size: bytes.length })
  res.status(201).json({
    image: {
      id: result.id,
      kind: result.kind,
      mime_type: result.mime_type,
      width: result.width,
      height: result.height,
    },
  })
}
