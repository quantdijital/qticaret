import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { fleetFacts, overviewOf } from "../../../../lib/fleet/fleet-facts"

/**
 * GET /admin/cp/fleet-overview (all staff; stage one of the control
 * plane's redesign): the live shops by health, the versions they report
 * against their targets, their setup checklists, their latest backups and
 * how many each of the shops list's views holds. Counts, versions, and
 * the name of the shop with the oldest backup: nothing the shops list
 * does not show every role already (not recorded, as the dashboard).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.json(overviewOf(await fleetFacts(req.scope, new Date())))
}
