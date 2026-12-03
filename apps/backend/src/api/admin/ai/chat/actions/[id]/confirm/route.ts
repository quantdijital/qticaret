import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { answerClick } from "../../view"

/**
 * POST /admin/ai/chat/actions/:id/confirm (adr/0093 Ek 2026-12-04): the
 * person approves their own card. The stored payload runs (the body sends
 * nothing), once: a second click on a done action is answered with its
 * outcome. 409 `ai.action_expired`, `ai.action_stale`, `ai.action_not_open`,
 * `ai.action_in_progress`; 403 `ai.action_forbidden` when their role
 * cannot make the change in the panel now.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await answerClick(req, res, "confirm")
}
