import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { readTurn, turnClaimStore } from "../../../../../../lib/ai/chat/turn-claim"

const TURN_ID = z.uuid()

/**
 * GET /admin/ai/chat/turns/:turn_id (adr/0093 Ek 2026-12-03): where the
 * signed-in person's turn stands, read from its claim without claiming it:
 * `running`, `done` with the conversation it went to, or `unknown` (failed,
 * lapsed, never sent, or another person's: the claim's key is the asker's
 * id and the turn's). The panel polls it while a repeated turn runs, so a
 * new conversation is found exactly, not guessed from the list. An id
 * that is no uuid is `unknown` and reads nothing.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const turnId = TURN_ID.safeParse(req.params["turn_id"])
  if (!turnId.success) {
    res.json({ status: "unknown" })
    return
  }
  res.json(await readTurn(turnClaimStore(), req.auth_context.actor_id, turnId.data))
}
