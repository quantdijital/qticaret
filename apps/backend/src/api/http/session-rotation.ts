import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { regenerateSession } from "@qticaret/server-kit"
import { errorSummary, logger } from "../../lib/logging"

/**
 * `POST /auth/session` opens the session on a fresh id (adr/0091 Ek
 * 2026-12-02 §4.1, open point 3). Medusa writes the sign-in into whatever
 * session the request arrives with, so an id planted or seen before the
 * sign-in (a sibling subdomain's cookie, someone's own earlier session)
 * would hold the new sign-in. Here, once Medusa has checked the bearer
 * token, the request's session is replaced: the old id is destroyed in the
 * store and the answer sets the new one. The second `POST /auth/session`
 * after a 2FA code renews it again. A failure stops the sign-in rather
 * than open it on the old id.
 */
export async function rotateSessionAtSignIn(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  // Set by Medusa's bearer check on this route; absent, the sign-in is refused anyway
  const { auth_context: signedIn } = req as unknown as {
    auth_context?: { auth_identity_id?: unknown }
  }
  if (!signedIn?.auth_identity_id) {
    next()
    return
  }
  try {
    await regenerateSession(req)
    next()
  } catch (error) {
    logger.warn({ event: "auth.session_rotate_failed", err: errorSummary(error) })
    next(error)
  }
}
