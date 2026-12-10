import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { CP_AUDIT_MODULE } from "../modules/cp-audit"
import type CpAuditModuleService from "../modules/cp-audit/service"
import { plansIn, tenantsIn } from "../workflows/modules"

/** The flag whose default turned off on 2026-12-03 (adr/0085 Ek 2026-12-03). */
export const OWN_KEYS_FLAG = "ai.own_keys"

/** The reason the kept exceptions carry; the tenant screen shows it. */
export const OWN_KEYS_KEPT_REASON =
  "2026-12-03 öncesi mağaza: kendi anahtar hakkı korundu (adr/0085 Ek 2026-12-03)"

/** Rows read at a time: shops, and packages by id (the module's list stops at 200). */
const PAGE = 200

/** An exception in force at `now`, as the plan document reads it (`plan-content.ts`). */
const holdsAt = (override: { expires_at?: Date | string | null }, now: Date): boolean =>
  override.expires_at === null ||
  override.expires_at === undefined ||
  new Date(override.expires_at).getTime() > now.getTime()

const holdsOwnKeys = (
  overrides: readonly { key: string; expires_at?: Date | string | null }[],
  now: Date
): boolean => overrides.some((each) => each.key === OWN_KEYS_FLAG && holdsAt(each, now))

/**
 * The shops that had their own AI keys open only through the flag's old
 * default (on): a package that names `ai.own_keys` keeps its own value, a
 * shop with an exception in force keeps that, so neither is touched. A
 * shop on no package had the default too, so it is kept. A shop whose
 * package cannot be read is not kept but named (`unknownPackage`): the
 * script widens no right it cannot see.
 */
export function shopsKeepingOwnKeys(input: {
  /** Every shop's id. */
  tenants: readonly string[]
  /** Shop id → its package's id (shops on no package are absent). */
  plans: ReadonlyMap<string, string>
  /** Package id → its flags as set. */
  packageFeatures: ReadonlyMap<string, Readonly<Record<string, boolean>>>
  /** Shops with an exception for the flag in force. */
  overridden: ReadonlySet<string>
}): { kept: string[]; unknownPackage: string[] } {
  const kept: string[] = []
  const unknownPackage: string[] = []
  for (const tenantId of input.tenants) {
    const packageId = input.plans.get(tenantId)
    const features = packageId === undefined ? {} : input.packageFeatures.get(packageId)
    if (features === undefined) {
      unknownPackage.push(tenantId)
    } else if (!Object.hasOwn(features, OWN_KEYS_FLAG) && !input.overridden.has(tenantId)) {
      kept.push(tenantId)
    }
  }
  return { kept: kept.sort(), unknownPackage: unknownPackage.sort() }
}

type Container = Pick<MedusaContainer, "resolve">

async function allTenantIds(container: Container): Promise<string[]> {
  const tenants = tenantsIn(container)
  const ids: string[] = []
  for (let skip = 0; ; skip += PAGE) {
    const rows = (await tenants.listTenants(
      {},
      { select: ["id"], order: { id: "ASC" }, skip, take: PAGE }
    )) as unknown as { id: string }[]
    ids.push(...rows.map((row) => row.id))
    if (rows.length < PAGE) {
      return ids
    }
  }
}

async function packageFeaturesOf(
  container: Container,
  packageIds: readonly string[]
): Promise<Map<string, Readonly<Record<string, boolean>>>> {
  const plans = plansIn(container)
  const features = new Map<string, Readonly<Record<string, boolean>>>()
  for (let at = 0; at < packageIds.length; at += PAGE) {
    for (const each of await plans.packages({ id: packageIds.slice(at, at + PAGE) })) {
      features.set(each.id, each.features)
    }
  }
  return features
}

/**
 * Own keys become a privilege on 2026-12-03 (`ai.own_keys` default off):
 * a shop that has them open today must not lose its AI silently at the
 * deploy. Each such shop gets its own exception `ai.own_keys = on` (no
 * end, the reason above), which the platform turns off by hand on the
 * tenant screen when it decides to. Runs once, on the `db:migrate` that
 * brings the new default; plan documents follow at the shop's next
 * reissue (they say "on" already). Each write first reads the shop's
 * exceptions again (an operator's choice made meanwhile stays) and is
 * audited before it is made: a crash between the two leaves an audit row
 * at worst, never a change without one. Returns what it did.
 */
export async function keepOwnKeys(
  container: Container,
  now: Date = new Date()
): Promise<{ kept: string[]; unknownPackage: string[] }> {
  const plans = plansIn(container)
  const tenants = await allTenantIds(container)
  const assigned = await plans.plansOf({})
  const packageFeatures = await packageFeaturesOf(container, [...new Set(assigned.values())])
  const overridden = new Set<string>()
  for (const tenantId of tenants) {
    if (holdsOwnKeys(await plans.featureOverridesOf(tenantId), now)) {
      overridden.add(tenantId)
    }
  }
  const found = shopsKeepingOwnKeys({ tenants, plans: assigned, packageFeatures, overridden })
  const audit = container.resolve<CpAuditModuleService>(CP_AUDIT_MODULE)
  const kept: string[] = []
  for (const tenantId of found.kept) {
    if (holdsOwnKeys(await plans.featureOverridesOf(tenantId), now)) {
      continue
    }
    await audit.record({
      kind: "system",
      action: "tenant.ai_own_keys_kept",
      actor_type: "system",
      resource_type: "tenant",
      resource_id: tenantId,
      changes: {
        feature_override: {
          key: OWN_KEYS_FLAG,
          from: assigned.has(tenantId) ? "package" : "default",
          to: true,
        },
      },
    })
    await plans.setFeatureOverride(tenantId, OWN_KEYS_FLAG, {
      enabled: true,
      reason: OWN_KEYS_KEPT_REASON,
      expires_at: null,
      created_by: null,
    })
    kept.push(tenantId)
  }
  return { kept, unknownPackage: found.unknownPackage }
}

export default async function aiOwnKeysKept({ container }: ExecArgs): Promise<void> {
  const { kept, unknownPackage } = await keepOwnKeys(container)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  logger.info(`ai-own-keys-kept: ${String(kept.length)} shop(s) keep their own AI keys`)
  if (unknownPackage.length > 0) {
    logger.warn(
      `ai-own-keys-kept: ${String(unknownPackage.length)} shop(s) on a package that could not be read, left as they are: ${unknownPackage.join(", ")}`
    )
  }
}
