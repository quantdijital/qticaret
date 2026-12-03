import type { MedusaRequest } from "@medusajs/framework/http"
import { errorSummary, rotateSessionAtSignIn } from "@qticaret/server-kit"
import { loggerOf } from "./request"

/**
 * `POST /auth/session` opens the session on a fresh id (adr/0091 Ek
 * 2026-12-02 §4.1): an id planted or seen before a sign-in holds nothing
 * after it. `noteSessionStart` then indexes the new id. The rule lives in
 * server-kit, shared with the shop backend.
 */
export const rotateSession = rotateSessionAtSignIn<MedusaRequest>((req, error) => {
  loggerOf(req)?.warn(`cp.session_rotate_failed ${JSON.stringify({ err: errorSummary(error) })}`)
})
