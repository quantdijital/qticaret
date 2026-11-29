import type { MedusaContainer } from "@medusajs/framework/types"
import { fleetIn, tenantsIn } from "../../workflows/modules"
import type { ClosureEvidence } from "./closure"

/** F16.11: what the shop's past says: ever live (its status history), its reports' orders. */
export async function closureEvidence(
  container: Pick<MedusaContainer, "resolve">,
  tenantId: string
): Promise<ClosureEvidence> {
  const [live, reports] = await Promise.all([
    tenantsIn(container).listTenantStatusChanges(
      { tenant_id: tenantId, to_status: "active" },
      { select: ["id"], take: 1 }
    ),
    fleetIn(container).orderEvidence(tenantId),
  ])
  return { went_live: live.length > 0, ...reports }
}
