import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { appearanceChanges, settingsOf } from "../../../../lib/appearance/views"
import { saveAppearanceWorkflow } from "../../../../workflows/appearance/appearance"
import { appearanceIn } from "../../../../workflows/modules"
import { noteAuditChanges } from "../../../http/audit"
import { actorOf } from "../tenants/params"
import { staffNames } from "../tenants/views"
import type { PostCpAppearanceType } from "./validators"

async function appearanceView(req: AuthenticatedMedusaRequest) {
  const row = await appearanceIn(req.scope).current()
  const names = await staffNames(req, [row?.updated_by ?? null])
  return {
    appearance: settingsOf(row),
    updated_at: row ? new Date(row.updated_at).toISOString() : null,
    updated_by: row?.updated_by ? (names[row.updated_by] ?? null) : null,
  }
}

/**
 * GET /admin/cp/appearance (every member; adr/0061 Ek 2026-12-10): the
 * panel's look, when and by whom it was last saved. The defaults until
 * the owner saves one.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.json(await appearanceView(req))
}

/**
 * POST /admin/cp/appearance (the owner; adr/0061 Ek 2026-12-10): the
 * look saved, every field; an image named must be one uploaded here for
 * that place (400 `cp.appearance_image_unknown`). The audit keeps what
 * changed; the images no longer named are dropped.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostCpAppearanceType>,
  res: MedusaResponse
): Promise<void> {
  const settings = req.validatedBody
  const { result: before } = await saveAppearanceWorkflow(req.scope).run({
    input: { settings, actor: actorOf(req) },
  })
  noteAuditChanges(req, appearanceChanges(settingsOf(before), settings))
  res.setHeader("Cache-Control", "no-store")
  res.json(await appearanceView(req))
}
