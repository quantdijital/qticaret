import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { endOtherAppSessions } from "../../../../../http/staff-app-session"
import { endOtherSessions } from "../../../../../http/staff-sessions"

/**
 * POST /admin/staff/me/sessions/end-others (the owner, 2026-11-06): the
 * signed-in member signs out everywhere but here: a computer left signed
 * in, a session they do not recognise. Their own sessions only: the
 * panel's and the staff app's (adr/0094 Ek 2026-12-11 §3), all but the
 * one asking.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const userId = req.auth_context.actor_id
  const web = await endOtherSessions(req, userId)
  const app = await endOtherAppSessions(req, userId, "end_others")
  res.json({ ended: web + app })
}
