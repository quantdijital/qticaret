import type { MedusaContainer } from "@medusajs/framework/types"
import { plansIn } from "../../workflows/modules"
import { FLEET_SHOPS_MAX } from "../../modules/ai-credits/service-usage"
import { OVERRIDE_FIELDS } from "../../modules/plans/types"
import type { OverrideRecord } from "../../modules/plans/types"
import { effectiveLimits } from "../plans/limits"
import { grantOfValue } from "./rollover"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Every shop's month's AI grant at `now` (adr/0085 K5), as `monthlyGrantOf`
 * reckons one shop's: its own exception while it holds, else its
 * package's; none without a package. Three reads for the whole fleet (the
 * shops' packages, the packages, the exceptions to this one key) instead
 * of two per shop. A shop not in the answer gets none.
 */
export async function monthlyGrantsOf(
  container: Container,
  now: Date
): Promise<Map<string, number>> {
  const plans = plansIn(container)
  const [assigned, packages, overrides] = await Promise.all([
    plans.plansOf({}),
    plans.packages({}),
    plans.listTenantOverrides(
      { key: "ai_free_credits_per_month" },
      { select: [...OVERRIDE_FIELDS], take: FLEET_SHOPS_MAX }
    ) as Promise<OverrideRecord[]>,
  ])
  const limitsOf = new Map(packages.map((each) => [each.id, each.limits]))
  const ownOf = new Map<string, OverrideRecord[]>()
  for (const override of overrides) {
    ownOf.set(override.tenant_id, [...(ownOf.get(override.tenant_id) ?? []), override])
  }
  const grants = new Map<string, number>()
  for (const tenantId of new Set([...assigned.keys(), ...ownOf.keys()])) {
    const packageId = assigned.get(tenantId)
    const limits = packageId === undefined ? null : (limitsOf.get(packageId) ?? null)
    const value = effectiveLimits(limits, ownOf.get(tenantId) ?? [], now).find(
      (each) => each.key === "ai_free_credits_per_month"
    )?.value
    grants.set(tenantId, grantOfValue(value))
  }
  return grants
}
