import type { MedusaRequest } from "@medusajs/framework/http"
import { rotateSessionAtSignIn } from "@qticaret/server-kit"
import { errorSummary, logger } from "../../lib/logging"

/**
 * `POST /auth/session` opens the session on a fresh id (adr/0091 Ek
 * 2026-12-02 §4.1): an id planted or seen before a sign-in holds nothing
 * after it. The panel's second `POST /auth/session` after a 2FA code
 * renews it again. The rule lives in server-kit, shared with the control plane.
 */
export const rotateSession = rotateSessionAtSignIn<MedusaRequest>((_req, error) => {
  logger.warn({ event: "auth.session_rotate_failed", err: errorSummary(error) })
})
