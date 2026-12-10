import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { setColorModeWorkflow } from "../../../../../workflows/appearance/preferences"
import { noteAuditChanges } from "../../../../http/audit"
import type { PostCpPreferencesType } from "../../appearance/validators"

/**
 * POST /admin/cp/me/preferences (every member; adr/0061 Ek 2026-12-10):
 * one's own light, dark or system for the panel, kept with one's account
 * (every browser the same); null follows the platform's default.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostCpPreferencesType>,
  res: MedusaResponse
): Promise<void> {
  const { color_mode } = req.validatedBody
  const { result } = await setColorModeWorkflow(req.scope).run({
    input: { userId: req.auth_context.actor_id, colorMode: color_mode },
  })
  noteAuditChanges(req, { color_mode: { from: result.before, to: color_mode } })
  res.setHeader("Cache-Control", "no-store")
  res.json({ color_mode })
}
