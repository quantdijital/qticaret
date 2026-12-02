import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { errorSummary, regenerateSession } from "@qticaret/server-kit"
import { loggerOf } from "./request"

/**
 * `POST /auth/session` opens the session on a fresh id (adr/0091 Ek
 * 2026-12-02 §4.1, open point 3; the shop's api/http/session-rotation.ts).
 * Medusa writes the sign-in into whatever session the request arrives
 * with, so an id planted or seen before the sign-in would hold it. Once
 * Medusa has checked the bearer token, the request's session is replaced:
 * the old id is destroyed in the store and the answer sets the new one,
 * which `noteSessionStart` then indexes. A failure stops the sign-in
 * rather than open it on the old id.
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
    loggerOf(req)?.warn(`cp.session_rotate_failed ${JSON.stringify({ err: errorSummary(error) })}`)
    next(error)
  }
}
