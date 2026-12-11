import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { claimsOf } from "./bearer"
import { rejectRequest } from "./reject"

/**
 * Medusa's `POST /auth/token/refresh` closed to staff bearer tokens
 * (adr/0094 Ek §7.1; follow-up of PR #735's review). It mints a fresh
 * one-day token from any good one, so a stolen staff token would outlive
 * its own `exp` and could still open an app session within the next ten
 * minutes. Nothing of ours needs it for staff: the panel signs in with a
 * cookie session, the staff app renews through `/auth/app-refresh`, and
 * the control plane's proxy never lets it through (route-allowlist.ts).
 * Customers keep it (the storefront renews its token there).
 *
 * The claims are read unverified: this can only refuse. A cookie session
 * is not looked at here; Medusa's refresh takes a bearer only, and the
 * support guard answers a support session before it gets that far.
 */
export function closeStaffTokenRefresh(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) {
  if (claimsOf(req)?.["actor_type"] === "user") {
    rejectRequest(
      req,
      res,
      401,
      { type: "unauthorized", message: "staff.token_refresh_closed" },
      "staff_token_refresh_closed"
    )
    return
  }
  next()
}
