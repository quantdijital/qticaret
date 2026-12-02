import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { eraseQuestion } from "../../../../../../workflows/marketplace/questions-reads"
import { questionIdOf } from "../../finance-validators"
import { channelOf } from "../../validators"

/**
 * `DELETE /admin/marketplaces/:channel/questions/:id`: the question's words
 * erased (KVKK; owner and admin): text, masked name and answer blanked,
 * the row kept so a later read does not bring them back.
 */
export async function DELETE(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const id = questionIdOf(req)
  await eraseQuestion(req.scope, channelOf(req), id)
  res.json({ id, erased: true })
}
