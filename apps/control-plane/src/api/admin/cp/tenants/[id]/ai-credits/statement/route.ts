import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { usageStatementOf } from "../../../../../../../lib/ai-credits/statement"
import { tenantParam } from "../../../../tenants/params"
import { staffNames } from "../../../../tenants/views"
import type { GetAiStatementType } from "../../../../ai/validators"

/**
 * GET /admin/cp/tenants/:id/ai-credits/statement?period=YYYY-MM (owner;
 * docs/23): one shop's AI credits for one Istanbul month, the current one
 * by default, at most 24 months back. Its operations by task (with the
 * margin at the platform's credit value), by service and model, by day;
 * the ledger's credits charged and given back per bucket; its paid
 * top-ups and its grants, corrections and expiries with who made them
 * (`actor_name` beside a staff member's id); the month's opening and
 * closing balance. Money in millionths of a US dollar; a top-up's
 * `amount` in kuruş. No prompt, answer or provider key exists to show.
 */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, GetAiStatementType>,
  res: MedusaResponse
): Promise<void> {
  const tenant = await tenantParam(req)
  const statement = await usageStatementOf(
    req.scope,
    tenant.id,
    req.validatedQuery.period,
    new Date()
  )
  const names = await staffNames(req, [
    ...statement.moves.map((move) => move.actor).filter((actor) => actor.startsWith("user_")),
    ...statement.purchases.map((purchase) => purchase.decided_by),
  ])
  res.setHeader("Cache-Control", "no-store")
  res.json({
    tenant: { id: tenant.id, name: tenant.name, shop_no: tenant.shop_no },
    ...statement,
    purchases: statement.purchases.map((purchase) => ({
      ...purchase,
      decided_by_name: purchase.decided_by === null ? null : (names[purchase.decided_by] ?? null),
    })),
    moves: statement.moves.map((move) => ({ ...move, actor_name: names[move.actor] ?? null })),
  })
}
