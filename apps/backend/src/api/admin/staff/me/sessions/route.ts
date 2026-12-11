import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { openAppSessionCount } from "../../../../http/staff-app-session"
import { openSessionCount } from "../../../../http/staff-sessions"

/**
 * GET /admin/staff/me/sessions (security review 2026-11-06): how many panel
 * sessions the signed-in member has open, this one counted; null when the
 * server cannot tell. Read from the member's own noted sessions only, and
 * their staff app sessions (adr/0094 Ek 2026-12-11 §3), counted in `open`
 * and on their own in `app`.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const userId = req.auth_context.actor_id
  const [web, app] = await Promise.all([
    openSessionCount(req, userId),
    openAppSessionCount(req.scope, userId),
  ])
  res.json({ open: web === null || app === null ? null : web + app, app })
}
