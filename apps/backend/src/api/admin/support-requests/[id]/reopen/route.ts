import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { setSupportStatusWorkflow } from "../../../../../workflows/support-desk"
import { AUDIT_RESOURCE_ID } from "../../../../http/audit/notes"

/** POST /admin/support-requests/:id/reopen (the owner's). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { result } = await setSupportStatusWorkflow(req.scope).run({
    input: {
      request_id: req.params["id"] ?? "",
      action: "reopen",
      user_id: req.auth_context.actor_id,
    },
  })
  res.locals[AUDIT_RESOURCE_ID] = result.id
  res.json({ request: result })
}
