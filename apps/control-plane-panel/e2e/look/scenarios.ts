import { NOW, RELEASES, TARGET, buildFleet, dayOf, iso } from "./fleet"
import type { Shop, Status } from "./fleet"
import { operationsOf } from "./runs"

/**
 * The look harness's three fleets: `busy` (forty shops, runs under way, a
 * failed setup, unhealthy and overdue shops), `healthy` (the same fleet with
 * nothing wrong and nothing running) and `empty` (no shop yet). Each answer
 * is shaped as the control plane's (apps/control-plane src/api/admin/cp).
 */
export type Scenario = "busy" | "healthy" | "empty"

const STATUSES: Status[] = [
  "provisioning",
  "active",
  "restricted",
  "suspended",
  "closing",
  "closed",
]
const LIVE: Status[] = ["provisioning", "active", "restricted", "suspended"]

function calm(shop: Shop): Shop {
  const setUp =
    shop.status !== "provisioning" && shop.status !== "closing" && shop.status !== "closed"
  return {
    ...shop,
    status: shop.status === "provisioning" ? "active" : shop.status,
    health:
      setUp || shop.status === "provisioning"
        ? { backend: "healthy", storefront: "healthy" }
        : shop.health,
    version:
      shop.version.reported || shop.status === "provisioning"
        ? { reported: TARGET, target: { version: TARGET.version }, drift: false }
        : shop.version,
    backup: shop.backup
      ? { ...shop.backup, status: "succeeded", error_code: null, bytes: 9_000_000, files: true }
      : null,
    setup: shop.setup
      ? Object.fromEntries(Object.keys(shop.setup).map((key) => [key, true]))
      : null,
    overdue: false,
    next_payment_on: shop.next_payment_on && shop.overdue ? dayOf(12) : shop.next_payment_on,
  }
}

export function fleetOf(scenario: Scenario): Shop[] {
  if (scenario === "empty") return []
  const fleet = buildFleet()
  if (scenario === "healthy") return fleet.map(calm)
  const ops = operationsOf(fleet).running
  return fleet.map((shop) => {
    const run = ops.find((op) => op.tenant?.id === shop.id)
    return run
      ? {
          ...shop,
          operation: {
            run_id: run.run_id,
            kind: run.kind,
            step: run.step?.name ?? null,
            started_at: run.started_at,
          },
        }
      : shop
  })
}

const worst = (shop: Shop) => {
  const states = [shop.health.backend, shop.health.storefront]
  return states.includes("unhealthy")
    ? "unhealthy"
    : states.includes("failing")
      ? "failing"
      : states.includes("healthy")
        ? "healthy"
        : null
}
const incomplete = (shop: Shop) =>
  shop.setup !== null && Object.values(shop.setup).some((done) => !done)

/** The list's views (new in stage one): which shops each takes in. */
export const VIEWS: Record<string, (shop: Shop) => boolean> = {
  unhealthy: (shop) => worst(shop) === "unhealthy" || worst(shop) === "failing",
  off_target: (shop) => shop.version.drift,
  setup_incomplete: incomplete,
  overdue: (shop) => shop.overdue,
  operating: (shop) => shop.operation !== null,
}

const ref = (shop: Shop) => ({ id: shop.id, name: shop.name, slug: shop.slug, status: shop.status })

/** `GET /admin/cp/dashboard` as today. */
export function dashboardOf(fleet: Shop[]) {
  const count = (status: Status) => fleet.filter((shop) => shop.status === status).length
  const paying = fleet.filter((shop) => shop.status === "active" || shop.status === "restricted")
  const overdue = fleet.filter((shop) => shop.overdue)
  const renewals = fleet
    .filter((shop) => shop.next_payment_on && !shop.overdue && shop.next_payment_on <= dayOf(30))
    .sort((a, b) => (a.next_payment_on ?? "").localeCompare(b.next_payment_on ?? ""))
  const unhealthy = fleet.filter((shop) => worst(shop) === "unhealthy")
  const failing = fleet.filter((shop) => worst(shop) === "failing")
  const stale = fleet.length > 0 && overdue.length > 0 ? fleet.slice(24, 25) : []
  return {
    today: dayOf(0),
    shops: {
      active: count("active"),
      restricted: count("restricted"),
      suspended: count("suspended"),
      provisioning: count("provisioning"),
      total: fleet.filter((shop) => shop.status !== "closed").length,
    },
    revenue: {
      mrr: paying.reduce((sum, shop) => sum + shop.price, 0),
      paying_count: paying.length,
      trial: { count: Math.min(3, paying.length), mrr: paying.length ? 147_000 : 0 },
      currency_code: "TRY",
    },
    overdue: {
      count: overdue.length,
      total: overdue.reduce((sum, shop) => sum + shop.price, 0),
      oldest: overdue.map((shop) => ({
        tenant: ref(shop),
        charge_id: `chg_${shop.slug}`,
        due_on: shop.next_payment_on,
        amount: shop.price,
      })),
    },
    renewals: {
      days: 30,
      from: dayOf(0),
      to: dayOf(30),
      count: renewals.length,
      total: renewals.reduce((sum, shop) => sum + shop.price, 0),
      open: { count: renewals.length, total: renewals.reduce((sum, shop) => sum + shop.price, 0) },
      projected: { count: 0, total: 0 },
      next: renewals.slice(0, 5).map((shop) => ({
        tenant: ref(shop),
        charge_id: `chg_${shop.slug}`,
        due_on: shop.next_payment_on,
        amount: shop.price,
        projected: false,
      })),
    },
    health: {
      unhealthy: unhealthy.length,
      failing: failing.length,
      stale: stale.length,
      stale_after_hours: 3,
      drift: fleet.filter((shop) => shop.version.drift).length,
      shops: [
        ...unhealthy.map((shop, index) => ({
          tenant: ref(shop),
          problem: "unhealthy",
          target: index === 0 ? "backend" : "storefront",
          since: iso(-(index + 1) * 47 * 60_000),
          error: "health.timeout",
        })),
        ...stale.map((shop) => ({
          tenant: ref(shop),
          problem: "stale",
          target: null,
          since: iso(-5 * 3_600_000),
          error: null,
        })),
      ].slice(0, 5),
    },
  }
}

/** `GET /admin/cp/fleet-overview` (new in stage one). */
export function overviewOf(fleet: Shop[]) {
  const live = fleet.filter((shop) => LIVE.includes(shop.status))
  const setUp = live.filter((shop) => shop.status !== "provisioning")
  const versions = new Map<string, number>()
  for (const shop of live) {
    if (shop.version.reported)
      versions.set(
        shop.version.reported.version,
        (versions.get(shop.version.reported.version) ?? 0) + 1
      )
  }
  const backedUp = setUp.filter((shop) => shop.backup?.status === "succeeded")
  const oldest = [...backedUp].sort((a, b) =>
    (a.backup?.at ?? "").localeCompare(b.backup?.at ?? "")
  )[0]
  return {
    live: live.length,
    health: {
      healthy: live.filter((shop) => worst(shop) === "healthy").length,
      failing: live.filter((shop) => worst(shop) === "failing").length,
      unhealthy: live.filter((shop) => worst(shop) === "unhealthy").length,
      unknown: live.filter((shop) => worst(shop) === null).length,
    },
    versions: {
      rows: RELEASES.filter((release) => versions.has(release.version)).map((release) => ({
        version: release.version,
        shops: versions.get(release.version) ?? 0,
        target: release.version === TARGET.version,
      })),
      on_target: live.filter((shop) => shop.version.reported && !shop.version.drift).length,
      off_target: live.filter((shop) => shop.version.drift).length,
      no_report: live.filter((shop) => !shop.version.reported).length,
    },
    setup: {
      complete: setUp.filter((shop) => shop.setup && !incomplete(shop)).length,
      incomplete: setUp.filter(incomplete).length,
      no_report: setUp.filter((shop) => !shop.setup).length,
    },
    backups: {
      succeeded: backedUp.length,
      failed: setUp.filter((shop) => shop.backup?.status === "failed").length,
      never: setUp.filter((shop) => !shop.backup).length,
      oldest: oldest?.backup ? { tenant: ref(oldest), at: oldest.backup.at } : null,
    },
    views: Object.fromEntries(
      Object.entries(VIEWS).map(([key, test]) => [key, live.filter(test).length])
    ),
  }
}

/** `GET /admin/cp/tenants` with its filters as the control plane applies them. */
export function listOf(fleet: Shop[], params: URLSearchParams) {
  const status = params.get("status")
  const q = (params.get("q") ?? "").toLocaleLowerCase("tr-TR")
  const view = params.get("view")
  const sort = params.get("sort") ?? "-created"
  const limit = Number(params.get("limit") ?? 20)
  const offset = Number(params.get("offset") ?? 0)
  let rows = fleet
    .filter((shop) => !status || shop.status === status)
    .filter(
      (shop) =>
        !q ||
        shop.name.toLocaleLowerCase("tr-TR").includes(q) ||
        shop.slug.includes(q) ||
        shop.shop_no.includes(q)
    )
    .filter((shop) => !view || (LIVE.includes(shop.status) && (VIEWS[view]?.(shop) ?? true)))
  const key = sort.replace(/^-/, "")
  const sign = sort.startsWith("-") ? -1 : 1
  rows = [...rows].sort(
    (a, b) =>
      sign *
      (key === "name"
        ? a.name.localeCompare(b.name, "tr")
        : a.created_at.localeCompare(b.created_at))
  )
  const counts = Object.fromEntries(
    STATUSES.map((each) => [each, fleet.filter((shop) => shop.status === each).length])
  )
  return {
    tenants: rows.slice(offset, offset + limit).map((shop) => ({ ...shop, price: undefined })),
    count: rows.length,
    limit,
    offset,
    counts,
  }
}

export { NOW }
