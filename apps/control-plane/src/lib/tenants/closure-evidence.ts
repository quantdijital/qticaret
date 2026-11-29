import type { MedusaContainer } from "@medusajs/framework/types"
import { orderCountResultSchema } from "@qticaret/types/control-plane"
import { provisioner } from "../provisioning/provider"
import type { ProvisionTarget } from "../provisioning/provisioner"
import { fleetIn, provisioningIn, tenantsIn } from "../../workflows/modules"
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

/**
 * F16.11 review M1/M2: every order the shop took, from its own database
 * (`tenant:order-count`); null when it could not be read: a failed or
 * timed-out command, an answer out of shape, no database.
 */
export async function directOrderCount(target: ProvisionTarget): Promise<number | null> {
  try {
    const result = await provisioner().runTenantCommand(target, { name: "order-count" })
    if (!result.ok) {
      return null
    }
    const parsed = orderCountResultSchema.safeParse(result.result)
    return parsed.success ? parsed.data.orders : null
  } catch {
    return null
  }
}

/**
 * Whether a deletion may run again though its mark is set (review L2): the
 * shop's latest run before `except` was a deletion that failed.
 */
export async function purgeRetryAllowed(
  container: Pick<MedusaContainer, "resolve">,
  tenantId: string,
  except: string | null = null
): Promise<boolean> {
  const runs = await provisioningIn(container).runsOf(tenantId, 2)
  const previous = runs.find((run) => run.id !== except)
  return previous?.kind === "purge" && previous.status === "failed"
}
