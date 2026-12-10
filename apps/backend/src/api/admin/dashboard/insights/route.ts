import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { PART_ROUTES } from "../../../../lib/insights"
import { decide } from "../../../../lib/staff/permissions"
import { decideSupport } from "../../../../lib/support-access/permissions"
import { isSupportActor } from "../../../../lib/support-access/session"
import { staffRoleOf } from "../../../http/staff-guard"
import { readInsights } from "./read"

/**
 * GET /admin/dashboard/insights: what changed or stands out in the shop
 * this week (dashboard "Öne çıkanlar"), found by rules, never by a model;
 * no credits. Each insight is given only to a person whose role may read
 * the report behind it (a support session, the reports it reaches); no
 * customer is named in one.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const role = await staffRoleOf(req)
  const support = isSupportActor(req.auth_context.actor_id)
  res.json(
    await readInsights(req.scope, (part) => {
      const route = PART_ROUTES[part]
      if (support) {
        return decideSupport("GET", route).allowed
      }
      return role !== null && role !== undefined && decide(role, "GET", route).allowed
    })
  )
}
