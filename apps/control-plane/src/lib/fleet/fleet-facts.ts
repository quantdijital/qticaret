import type { MedusaContainer } from "@medusajs/framework/types"
import type { HealthState } from "../../modules/fleet/models/health"
import type { ReportedRelease, TargetRecord } from "../../modules/fleet/service-releases"
import type { BackupSeen } from "../../modules/provisioning/service"
import { billingIn, fleetIn, provisioningIn } from "../../workflows/modules"
import { istanbulDay } from "../billing/days"
import { isProbed } from "./health-probe"
import { liveShops } from "./release-views"
import type { LiveShop } from "./release-views"
import { compareVersions, drifts } from "./releases"
import { SHOP_VIEWS } from "./shop-views"
import type { ShopView } from "./shop-views"

type Container = Pick<MedusaContainer, "resolve">

export { SHOP_VIEWS }
export type { ShopView }

/**
 * What the fleet looks like now (stage one of the control plane's
 * redesign, docs/18 "Üst panel: yönetim merkezi dili"), read once for the
 * overview and the shops list's views: every live shop (`liveShops`, the
 * releases' bound) with its worse probed health, its latest report and
 * target, its setup checklist, its latest backup, whether it has a
 * payment overdue and a run under way. Bounded reads only, no query per
 * shop; nothing personal (names and addresses of shops only).
 */

/** Newest version first; a reported version that is not strict semver goes last, by text. */
function safeCompare(a: string, b: string): number {
  const order = compareVersions(a, b)
  return Number.isNaN(order) ? a.localeCompare(b) : order
}

const SEVERITY: Record<HealthState, number> = { healthy: 0, failing: 1, unhealthy: 2 }
// Shops per statement when a list of them is looked up
const CHUNK = 1_000

export interface FleetFacts {
  shops: LiveShop[]
  /** Each shop's worse probed standing; absent: never probed or not probed. */
  health: Map<string, HealthState>
  reports: Map<string, ReportedRelease>
  targets: Map<string, TargetRecord>
  /** Shops whose latest checklist has a step open, and shops that sent one at all. */
  setupIncomplete: Set<string>
  setupReported: Set<string>
  backups: Map<string, BackupSeen>
  overdue: Set<string>
  operating: Set<string>
}

async function worstHealth(container: Container, shops: readonly LiveShop[]) {
  const status = new Map(shops.map((shop) => [shop.id, shop.status]))
  const out = new Map<string, HealthState>()
  const ids = shops.map((shop) => shop.id)
  for (let at = 0; at < ids.length; at += CHUNK) {
    for (const row of await fleetIn(container).healthOf(ids.slice(at, at + CHUNK))) {
      if (!isProbed(status.get(row.tenant_id) ?? "", row.target)) {
        continue
      }
      const held = out.get(row.tenant_id)
      if (held === undefined || SEVERITY[row.state] > SEVERITY[held]) {
        out.set(row.tenant_id, row.state)
      }
    }
  }
  return out
}

export async function fleetFacts(container: Container, now: Date): Promise<FleetFacts> {
  const shops = await liveShops(container)
  const ids = shops.map((shop) => shop.id)
  const live = new Set(ids)
  const fleet = fleetIn(container)
  const [health, reports, targets, setups, backups, overdue, operating] = await Promise.all([
    worstHealth(container, shops),
    fleet.latestReports(ids),
    fleet.targetsOf(ids),
    fleet.latestSetups(ids),
    provisioningIn(container).latestBackups(ids),
    billingIn(container).overdueTenants(istanbulDay(now), undefined),
    provisioningIn(container).runningTenants(),
  ])
  const setupIncomplete = new Set(
    [...setups].filter(([, seen]) => Object.values(seen.setup).includes(false)).map(([id]) => id)
  )
  const only = (set: Set<string>) => new Set([...set].filter((id) => live.has(id)))
  return {
    shops,
    health,
    reports,
    targets,
    setupIncomplete,
    setupReported: new Set(setups.keys()),
    backups,
    overdue: only(overdue),
    operating: only(operating),
  }
}

/** Whether a live shop's latest report is not its target (both known). */
const offTarget = (facts: FleetFacts, id: string) =>
  drifts(facts.reports.get(id) ?? null, facts.targets.get(id)?.release ?? null)

/** The live shops each view takes in. */
export function viewSets(facts: FleetFacts): Record<ShopView, Set<string>> {
  const ids = facts.shops.map((shop) => shop.id)
  const state = (id: string) => facts.health.get(id)
  return {
    unhealthy: new Set(ids.filter((id) => state(id) === "unhealthy" || state(id) === "failing")),
    off_target: new Set(ids.filter((id) => offTarget(facts, id))),
    setup_incomplete: facts.setupIncomplete,
    overdue: facts.overdue,
    operating: facts.operating,
  }
}

/** How many live shops each view holds. */
export const viewCounts = (sets: Record<ShopView, Set<string>>): Record<ShopView, number> =>
  Object.fromEntries(SHOP_VIEWS.map((view) => [view, sets[view].size])) as Record<ShopView, number>

/** Whether a live shop's setup has run (it reports, it is backed up): not one still being set up. */
const setUp = (shop: LiveShop) => shop.status !== "provisioning"

/**
 * GET /admin/cp/fleet-overview's answer: the live shops by health, the
 * versions they report against their targets, their setup checklists,
 * their latest backups, and the list's views counted.
 */
export function overviewOf(facts: FleetFacts) {
  const { shops } = facts
  const running = shops.filter(setUp)
  const byVersion = new Map<string, number>()
  for (const report of facts.reports.values()) {
    byVersion.set(report.version, (byVersion.get(report.version) ?? 0) + 1)
  }
  const targetVersions = new Set(
    [...facts.targets.values()].flatMap((target) =>
      target.release ? [target.release.version] : []
    )
  )
  const backedUp = running.flatMap((shop) => {
    const seen = facts.backups.get(shop.id)
    return seen?.status === "succeeded" ? [{ shop, at: seen.at }] : []
  })
  const oldest = backedUp.sort((a, b) => a.at.getTime() - b.at.getTime())[0] ?? null
  const health = (state: HealthState | undefined) =>
    shops.filter((shop) => facts.health.get(shop.id) === state).length
  return {
    live: shops.length,
    health: {
      healthy: health("healthy"),
      failing: health("failing"),
      unhealthy: health("unhealthy"),
      unknown: health(undefined),
    },
    versions: {
      rows: [...byVersion]
        .map(([version, count]) => ({ version, shops: count, target: targetVersions.has(version) }))
        .sort((a, b) => safeCompare(b.version, a.version)),
      on_target: shops.filter(
        (shop) =>
          facts.reports.has(shop.id) &&
          facts.targets.get(shop.id)?.release &&
          !offTarget(facts, shop.id)
      ).length,
      off_target: shops.filter((shop) => offTarget(facts, shop.id)).length,
      no_report: shops.filter((shop) => !facts.reports.has(shop.id)).length,
    },
    setup: {
      complete: running.filter(
        (shop) => facts.setupReported.has(shop.id) && !facts.setupIncomplete.has(shop.id)
      ).length,
      incomplete: running.filter((shop) => facts.setupIncomplete.has(shop.id)).length,
      no_report: running.filter((shop) => !facts.setupReported.has(shop.id)).length,
    },
    backups: {
      succeeded: backedUp.length,
      failed: running.filter((shop) => facts.backups.get(shop.id)?.status === "failed").length,
      never: running.filter((shop) => !facts.backups.has(shop.id)).length,
      oldest: oldest
        ? {
            tenant: {
              id: oldest.shop.id,
              name: oldest.shop.name,
              slug: oldest.shop.slug,
              status: oldest.shop.status,
            },
            at: oldest.at,
          }
        : null,
    },
    views: viewCounts(viewSets(facts)),
  }
}
