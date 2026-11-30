import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { emailCreditsRemaining } from "@qticaret/types/control-plane"
import { emailCreditsStatus } from "../../../../lib/control-plane/email-credits"
import { marketingCreditsEnforced } from "../../../../workflows/campaigns/credits"

/**
 * GET /admin/messaging/email-credits (docs/27 M2): the marketing e-mail
 * credits for the campaigns screen and Settings: the month's allowance
 * and what is left of it, bought credits, the month's use, transactional
 * e-mail against its fair-use line, the packs and the open request.
 * `enforced` false when the shop does not send through the relay (Resend
 * or its own mail server): the numbers are information only then. Only
 * `{ available: false }` when the control plane cannot say. Owner and
 * admin (`permission-rules.ts`); the answer kept 60 seconds.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  const [status, enforced] = await Promise.all([
    emailCreditsStatus(),
    marketingCreditsEnforced(req.scope),
  ])
  if (status === null) {
    res.json({ available: false })
    return
  }
  res.json({ available: true, enforced, remaining: emailCreditsRemaining(status), ...status })
}
