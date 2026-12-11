import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendTestPushWorkflow } from "../../../../../../../workflows/staff-push/test-push"

/**
 * POST /admin/staff/me/push-devices/:id/test (the setting's "Deneme
 * bildirimi gönder"): a test push to the caller's own device. `outcome`:
 * `sent`, `gone` (the subscription is no more; the device was removed) or
 * `failed`, or for an app `unsent` (this server's FCM account was refused).
 * A few per member a quarter hour (`push_test`).
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { result } = await sendTestPushWorkflow(req.scope).run({
    input: { user_id: req.auth_context.actor_id, id: req.params["id"] ?? "" },
  })
  res.json({ sent: result === "sent", outcome: result })
}
