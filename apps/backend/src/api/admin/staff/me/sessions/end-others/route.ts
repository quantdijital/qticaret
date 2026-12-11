import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { forgetPushDevicesOnSecurityChange } from "../../../../../../workflows/staff-push/retention"
import { endOtherSessions } from "../../../../../http/staff-sessions"

/**
 * POST /admin/staff/me/sessions/end-others (the owner, 2026-11-06): the
 * signed-in member signs out everywhere but here: a computer left signed
 * in, a session they do not recognise. Their own sessions only.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const userId = req.auth_context.actor_id
  const ended = await endOtherSessions(req, userId)
  // Their push devices too (security review B2, PR #731): one a stranger's session
  // registered goes with it; this browser registers again
  await forgetPushDevicesOnSecurityChange(req.scope, userId)
  res.json({ ended })
}
