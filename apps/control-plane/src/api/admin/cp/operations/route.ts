import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { operationsOf } from "../../../../lib/fleet/operations"
import { staffNames } from "../tenants/views"

/**
 * GET /admin/cp/operations (owner, operator: who reads a shop's runs;
 * stage one of the control plane's redesign): the fleet's runs under way
 * and the ones that failed this week, each with its shop, the step it is
 * on or failed at and who asked, and a daily tally of the last two weeks.
 * What a shop's "Altyapı" tab shows its readers, across the fleet; read
 * only, not recorded (no personal data: staff names, shop names).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.json(await operationsOf(req.scope, new Date(), (ids) => staffNames(req, ids)))
}
