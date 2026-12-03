import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { CP_AUDIT_MODULE } from "../modules/cp-audit"
import type CpAuditModuleService from "../modules/cp-audit/service"
import { plansIn } from "../workflows/modules"

/** The flag whose default turned off on 2026-12-03 (adr/0085 Ek 2026-12-03). */
export const OWN_KEYS_FLAG = "ai.own_keys"

/** The reason the kept exceptions carry; the tenant screen shows it. */
export const OWN_KEYS_KEPT_REASON =
  "2026-12-03 öncesi mağaza: kendi anahtar hakkı korundu (adr/0085 Ek 2026-12-03)"

/**
 * The shops that had their own AI keys open only through the flag's old
 * default (on): a package that names `ai.own_keys` keeps its own value,
 * and a shop with its own exception keeps that, so neither is touched.
 */
export function shopsKeepingOwnKeys(input: {
  /** Shop id → its package's id. */
  plans: ReadonlyMap<string, string>
  /** Package id → its flags as set. */
  packageFeatures: ReadonlyMap<string, Readonly<Record<string, boolean>>>
  /** Shops with an exception for the flag already. */
  overridden: ReadonlySet<string>
}): string[] {
  const kept: string[] = []
  for (const [tenantId, packageId] of input.plans) {
    const features = input.packageFeatures.get(packageId) ?? {}
    if (!Object.hasOwn(features, OWN_KEYS_FLAG) && !input.overridden.has(tenantId)) {
      kept.push(tenantId)
    }
  }
  return kept.sort()
}

/** An exception in force at `now`, as the plan document reads it (`plan-content.ts`). */
const holdsAt = (override: { expires_at?: Date | string | null }, now: Date): boolean =>
  override.expires_at === null ||
  override.expires_at === undefined ||
  new Date(override.expires_at).getTime() > now.getTime()

/**
 * Own keys become a privilege on 2026-12-03 (`ai.own_keys` default off):
 * a shop that has them open today must not lose its AI silently at the
 * deploy. Each such shop gets its own exception `ai.own_keys = on` (no
 * end, the reason above, audited as a system change), which the platform
 * turns off by hand on the tenant screen when it decides to. Runs once,
 * on the `db:migrate` that brings the new default; plan documents follow
 * at the shop's next reissue (they say "on" already). Returns the shops.
 */
export async function keepOwnKeys(
  container: Pick<MedusaContainer, "resolve">,
  now: Date = new Date()
): Promise<string[]> {
  const plans = plansIn(container)
  const assigned = await plans.plansOf({})
  const packages = await plans.packages()
  const overridden = new Set<string>()
  for (const tenantId of assigned.keys()) {
    const overrides = await plans.featureOverridesOf(tenantId)
    // Only an exception that still holds keeps the shop's word; an expired one already
    // fell back to the old default (on), so that shop is kept like the others
    if (overrides.some((each) => each.key === OWN_KEYS_FLAG && holdsAt(each, now))) {
      overridden.add(tenantId)
    }
  }
  const kept = shopsKeepingOwnKeys({
    plans: assigned,
    packageFeatures: new Map(packages.map((each) => [each.id, each.features])),
    overridden,
  })
  const audit = container.resolve<CpAuditModuleService>(CP_AUDIT_MODULE)
  for (const tenantId of kept) {
    await plans.setFeatureOverride(tenantId, OWN_KEYS_FLAG, {
      enabled: true,
      reason: OWN_KEYS_KEPT_REASON,
      expires_at: null,
      created_by: null,
    })
    await audit.record({
      kind: "system",
      action: "tenant.ai_own_keys_kept",
      actor_type: "system",
      resource_type: "tenant",
      resource_id: tenantId,
      changes: { feature_override: { key: OWN_KEYS_FLAG, from: "package", to: true } },
    })
  }
  return kept
}

export default async function aiOwnKeysKept({ container }: ExecArgs): Promise<void> {
  const kept = await keepOwnKeys(container)
  container
    .resolve(ContainerRegistrationKeys.LOGGER)
    .info(`ai-own-keys-kept: ${String(kept.length)} shop(s) keep their own AI keys`)
}
