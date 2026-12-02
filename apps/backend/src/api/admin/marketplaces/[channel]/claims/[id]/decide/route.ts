import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { decideClaimFromPanel } from "../../../../../../../workflows/marketplace/claims-decide"
import { channelOf } from "../../../validators"
import type { AdminPostClaimDecisionType } from "../../validators"

/**
 * `POST /admin/marketplaces/:channel/claims/:id/decide` (T-P8): the shop's
 * approval (back in stock or not) or rejection, kept on the claim; the
 * claims job tells the marketplace within five minutes (a marketplace call
 * never runs in the panel's request, adr/0092 §8). 409
 * `marketplaces.claim_not_waiting` when it is not waiting for a decision.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostClaimDecisionType>,
  res: MedusaResponse
): Promise<void> {
  const body = req.validatedBody
  await decideClaimFromPanel(
    req.scope,
    channelOf(req),
    req.params["id"] ?? "",
    {
      decision: body.decision,
      ...(body.restock !== undefined ? { restock: body.restock } : {}),
      ...(body.reason_id !== undefined ? { reason_id: body.reason_id } : {}),
      ...(body.text !== undefined ? { text: body.text } : {}),
    },
    req.auth_context.actor_id
  )
  res.status(202).json({ queued: true })
}
