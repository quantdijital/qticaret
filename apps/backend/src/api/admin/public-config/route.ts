import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { planStateOf } from "../../../lib/plan-limits/check"
import { turnstilePublic } from "../../../lib/security/turnstile/public"

// The sign-in page reads it before anyone has signed in
export const AUTHENTICATE = false

/**
 * GET /admin/public-config (adr/0044 Ek 2026-11-24): what the panel's
 * sign-in and password reset pages need before a session: Turnstile's
 * public site key, and the shop's Mağaza No as its signed plan document
 * gives it (owner decision 2026-11-29; no secret: it is what the owner
 * types at the platform's panel entry). Nothing else, nothing secret.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  // A plan state that cannot be read leaves the number out, never the page
  const shopNo = await planStateOf(req.scope)
    .then((state) => state.shop_no)
    .catch(() => null)
  res.setHeader("Cache-Control", "no-store")
  res.json({ turnstile: turnstilePublic(), shop_no: shopNo })
}
