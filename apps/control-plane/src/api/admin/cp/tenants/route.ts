import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { parseEnv } from "../../../../lib/env"
import { fleetFacts, viewSets } from "../../../../lib/fleet/fleet-facts"
import { istanbulDay } from "../../../../lib/billing/days"
import { listVersions } from "../../../../lib/fleet/release-views"
import { reissuePlanDocuments } from "../../../../lib/fleet/reissue"
import { latestBackupViews } from "../../../../lib/provisioning/backups"
import { shopDomainsOf } from "../../../../lib/tenants/domain-env"
import { storefrontHostname } from "../../../../lib/tenants/hostname"
import { DEFAULT_SECTOR_PACK, defaultPresetOf } from "../../../../lib/tenants/sector-packs"
import type { HealthTarget } from "../../../../modules/fleet/models/health"
import { billingIn, fleetIn, provisioningIn } from "../../../../workflows/modules"
import { createTenantWorkflow } from "../../../../workflows/tenants/create-tenant"
import { noteAuditChanges, noteAuditResource } from "../../../http/audit"
import { cpStaff } from "../../../http/caller"
import { actorOf, plansOf, tenantsOf } from "./params"
import type { GetTenantsType, PostTenantType } from "./validators"

interface ListRow {
  id: string
  slug: string
  shop_no: string
  name: string
  status: string
  status_changed_at: Date
  created_at: Date
  domains?: { hostname: string; is_primary: boolean }[]
}

const ORDERS = {
  "-created": { created_at: "DESC", id: "DESC" },
  created: { created_at: "ASC", id: "ASC" },
  name: { name: "ASC", id: "ASC" },
  "-name": { name: "DESC", id: "DESC" },
} as const

/** Both narrowings at once: a package's shops and a view's; null when neither narrows. */
const both = (a: string[] | null, b: Set<string> | null) =>
  a && b ? a.filter((id) => b.has(id)) : (a ?? (b ? [...b] : null))

// `%` and `_` typed into the search are letters, not patterns
const likeOf = (q: string) => `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`

/** The shops on a package, when the list is narrowed to one; null when it is not. */
async function onPackage(req: AuthenticatedMedusaRequest, packageId: string | undefined) {
  return packageId ? [...(await plansOf(req).plansOf({ package_id: packageId })).keys()] : null
}

/**
 * GET /admin/cp/tenants (all staff): the shops, newest first, by name,
 * slug or Mağaza No, status and package, with each one's primary address and package,
 * and how many are in each status (the list's tabs), and its health
 * standing (Ek C13), version (Ek C18) and setup checklist (Ek C21). No contact here: the list
 * reads no personal data. Stage one of the redesign: narrowed to a view (a
 * reason to look, `SHOP_VIEWS`) and ordered by `sort`; each row says whether
 * a payment is overdue and which run is under way (the views' counts are
 * the fleet overview's).
 */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, GetTenantsType>,
  res: MedusaResponse
): Promise<void> {
  const { q, status, package_id, view, sort, limit, offset } = req.validatedQuery as GetTenantsType
  // A view reads the fleet once (bounded, lib/fleet/fleet-facts.ts); a plain list does not
  const inView = view ? viewSets(await fleetFacts(req.scope, new Date()))[view] : null
  const ids = both(await onPackage(req, package_id), inView)
  const service = tenantsOf(req)
  const counts = await service.statusCounts()
  if (ids?.length === 0) {
    res.json({ tenants: [], count: 0, limit, offset, counts })
    return
  }
  const [rows, count] = (await service.listAndCountTenants(
    {
      ...(status ? { status } : {}),
      ...(ids ? { id: ids } : {}),
      ...(q
        ? {
            $or: [
              { name: { $ilike: likeOf(q) } },
              { slug: { $ilike: likeOf(q) } },
              // The Mağaza No an owner reads out on the phone
              { shop_no: { $ilike: likeOf(q) } },
            ],
          }
        : {}),
    },
    {
      select: [
        "id",
        "slug",
        "shop_no",
        "name",
        "status",
        "status_changed_at",
        "created_at",
        "domains.hostname",
        "domains.is_primary",
      ],
      relations: ["domains"],
      order: ORDERS[sort],
      skip: offset,
      take: limit,
    }
  )) as unknown as [ListRow[], number]
  const plans = await plansOf(req).plansOf({ tenant_id: rows.map((row) => row.id) })
  const packageIds = [...new Set(plans.values())]
  const packages = packageIds.length > 0 ? await plansOf(req).packages({ id: packageIds }) : []
  const byId = new Map(packages.map((each) => [each.id, each]))
  // Ek C13: each shop's latest standing per probed target, for the list's health column
  const standings = await fleetIn(req.scope).healthOf(rows.map((row) => row.id))
  // Ek C16: each shop's next payment day (its oldest open charge, else its next renewal)
  const nextPayments = await billingIn(req.scope).nextPayments(rows.map((row) => row.id))
  // Ek C18: what each runs (its latest report) and whether that is its target
  const versions = await listVersions(
    req.scope,
    rows.map((row) => row.id)
  )
  // Ek C21: each one's setup checklist from its latest report (yes/no only)
  const setups = await fleetIn(req.scope).latestSetups(rows.map((row) => row.id))
  // Audit 3.2: each one's latest backup, for the list's health column
  const backups = await latestBackupViews(
    req.scope,
    rows.map((row) => row.id)
  )
  // Stage one: the run under way of each, with the step it is on, and the overdue ones
  const running = await provisioningIn(req.scope).runningOf(rows.map((row) => row.id))
  // Security review L1: the run's id and step are who reads runs' (owner, operator); others see it runs
  const readsRuns = ["owner", "operator"].includes((await cpStaff(req).roleOf(actorOf(req))) ?? "")
  const operationOf = (id: string) => {
    const run = running.get(id)
    if (!run) {
      return null
    }
    return readsRuns
      ? run
      : { run_id: null, kind: run.kind, step: null, started_at: run.started_at }
  }
  // Security review L2: this page's shops only
  const overdue = await billingIn(req.scope).overdueTenants(
    istanbulDay(new Date()),
    rows.map((row) => row.id)
  )
  const healthOf = (id: string, target: HealthTarget) =>
    standings.find((each) => each.tenant_id === id && each.target === target)?.state ?? null
  res.setHeader("Cache-Control", "no-store")
  res.json({
    tenants: rows.map((row) => {
      const chosen = byId.get(plans.get(row.id) ?? "")
      return {
        id: row.id,
        slug: row.slug,
        shop_no: row.shop_no,
        name: row.name,
        status: row.status,
        status_changed_at: row.status_changed_at,
        created_at: row.created_at,
        primary_hostname: row.domains?.find((each) => each.is_primary)?.hostname ?? null,
        package: chosen ? { id: chosen.id, code: chosen.code, name: chosen.name } : null,
        next_payment_on: nextPayments.get(row.id) ?? null,
        health: {
          backend: healthOf(row.id, "backend"),
          storefront: healthOf(row.id, "storefront"),
        },
        version: versions.get(row.id) ?? { reported: null, target: null, drift: false },
        setup: setups.get(row.id)?.setup ?? null,
        backup: backups.get(row.id) ?? null,
        operation: operationOf(row.id),
        overdue: overdue.has(row.id),
      }
    }),
    count,
    limit,
    offset,
    counts,
  })
}

/**
 * POST /admin/cp/tenants (owner, operator): a new shop as a record
 * (adr/0061 §2): `provisioning`, its fallback storefront host (lib/tenants/hostname.ts),
 * optionally its package, sector pack (C11) and ready-made look (adr/0063
 * task 2.7; not said: the pack's first). Bringing it up is the
 * setup's (C10); C11's wizard starts it once the record is filled in.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostTenantType>,
  res: MedusaResponse
): Promise<void> {
  const { name, slug, package_id, sector_pack, preset, storefront_contact, sample_catalog } =
    req.validatedBody
  const { result: tenant } = await createTenantWorkflow(req.scope).run({
    input: {
      name,
      slug,
      hostname: storefrontHostname(slug, shopDomainsOf(parseEnv())),
      created_by: actorOf(req),
      package_id: package_id ?? null,
      sector_pack: sector_pack ?? null,
      // adr/0063 task 2.7: not said, the pack's first look; null, none
      preset: preset === undefined ? defaultPresetOf(sector_pack ?? DEFAULT_SECTOR_PACK) : preset,
      storefront_contact: storefront_contact ?? true,
      sample_catalog: sample_catalog ?? false,
    },
  })
  noteAuditResource(req, tenant.id)
  noteAuditChanges(req, {
    slug: { to: slug },
    status: { to: tenant.status },
    // Security review 2026-11-29 D1: the choice that writes sample products at setup
    ...(sample_catalog ? { sample_catalog: { to: true } } : {}),
  })
  if (package_id) {
    // Its first plan document, kept for its setup (C10) and its first pull (Ek C9)
    await reissuePlanDocuments(req.scope, [tenant.id])
  }
  res.json({ tenant: { id: tenant.id, slug: tenant.slug, status: tenant.status } })
}
