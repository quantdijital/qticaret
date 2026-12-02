import type { MedusaContainer } from "@medusajs/framework/types"
import type { FleetRun, FleetStep } from "../../modules/provisioning/service"
import { STALE_AFTER_MS } from "../../modules/provisioning/service"
import { provisioningIn, tenantsIn } from "../../workflows/modules"
import { addDays, istanbulDay } from "../billing/days"

type Container = Pick<MedusaContainer, "resolve">

/** Runs listed per kind (under way, failed lately); the counts say how many in all. */
export const OPERATIONS_LIST = 20
/** How far back a failed run is listed. */
export const FAILED_DAYS = 7
/** The daily tally's days, today included. */
export const TALLY_DAYS = 14

interface ShopRef {
  id: string
  name: string
  slug: string
  status: string
}

const DONE = new Set(["succeeded", "skipped"])

/**
 * One run as the operations view shows it: its kind and state, its shop,
 * who asked (a name), the step it is on (under way) or failed at, how far
 * it got, and whether a run under way has gone silent (its process may
 * have stopped; the next run of the shop closes it). No output, no port.
 */
function rowOf(
  run: FleetRun,
  steps: readonly FleetStep[],
  shops: ReadonlyMap<string, ShopRef>,
  names: Readonly<Record<string, string>>,
  now: Date
) {
  const own = steps.filter((step) => step.run_id === run.id)
  const current =
    run.status === "running"
      ? (own.find((step) => step.status === "running") ??
        own.find((step) => step.status === "pending") ??
        null)
      : (own.find((step) => step.status === "failed") ?? null)
  return {
    run_id: run.id,
    kind: run.kind,
    status: run.status,
    tenant: shops.get(run.tenant_id) ?? { id: run.tenant_id, name: null, slug: null, status: null },
    started_at: run.started_at,
    finished_at: run.finished_at,
    error_code: run.error_code,
    requested_by: run.requested_by ? (names[run.requested_by] ?? null) : null,
    step: current
      ? {
          name: current.name,
          position: current.position,
          started_at: current.started_at,
          error_code: current.error_code,
        }
      : null,
    steps: { total: own.length, done: own.filter((step) => DONE.has(step.status)).length },
    silent:
      run.status === "running" &&
      now.getTime() - new Date(run.heartbeat_at).getTime() > STALE_AFTER_MS,
  }
}

/**
 * GET /admin/cp/operations's answer: the fleet's runs under way and the
 * ones that failed in the last `FAILED_DAYS` days, each with its step,
 * how many of each, and per Istanbul day of the last `TALLY_DAYS` how many
 * runs ended well and how many failed (every day present, zeros included).
 */
export async function operationsOf(
  container: Container,
  now: Date,
  staffNames: (ids: readonly (string | null)[]) => Promise<Record<string, string>>
) {
  const provisioning = provisioningIn(container)
  const today = istanbulDay(now)
  const firstDay = addDays(today, -(TALLY_DAYS - 1))
  // The first day's Istanbul midnight (UTC+3 the year round)
  const tallyFrom = new Date(`${firstDay}T00:00:00.000+03:00`)
  const [runs, tally] = await Promise.all([
    provisioning.fleetRuns({
      failedSince: new Date(now.getTime() - FAILED_DAYS * 24 * 60 * 60 * 1000),
      limit: OPERATIONS_LIST,
    }),
    provisioning.runTally(tallyFrom),
  ])
  const listed = [...runs.running, ...runs.failed]
  const tenantIds = [...new Set(listed.map((run) => run.tenant_id))]
  const shops = tenantIds.length
    ? ((await tenantsIn(container).listTenants(
        { id: tenantIds },
        { select: ["id", "name", "slug", "status"], take: tenantIds.length }
      )) as unknown as ShopRef[])
    : []
  const byId = new Map(shops.map((shop) => [shop.id, shop]))
  const names = await staffNames(listed.map((run) => run.requested_by))
  const counted = new Map(tally.map((row) => [row.day, row]))
  return {
    running: runs.running.map((run) => rowOf(run, runs.steps, byId, names, now)),
    failed: runs.failed.map((run) => rowOf(run, runs.steps, byId, names, now)),
    counts: { running: runs.counts.running, failed_7d: runs.counts.failed },
    days: Array.from({ length: TALLY_DAYS }, (_, index) => {
      const day = addDays(firstDay, index)
      const row = counted.get(day)
      return { day, succeeded: row?.succeeded ?? 0, failed: row?.failed ?? 0 }
    }),
  }
}
