import type { MedusaRequest } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { platformFlags } from "@qticaret/types/control-plane"
import { domainView } from "../../../../lib/domains/view"
import { effectiveFlags } from "../../../../lib/fleet/plan-content"
import { tenantVersionOf } from "../../../../lib/fleet/release-views"
import { effectiveLimits } from "../../../../lib/plans/limits"
import { billingIn, fleetIn } from "../../../../workflows/modules"
import { omit } from "../../../../lib/omit"
import { latestBackupViews } from "../../../../lib/provisioning/backups"
import { removalProblem } from "../../../../lib/tenants/closure"
import { closureEvidence } from "../../../../lib/tenants/closure-evidence"
import { parseEnv } from "../../../../lib/env"
import { panelHostname } from "../../../../lib/tenants/hostname"
import { maskEmail, maskPhone } from "../../../../lib/tenants/mask"
import { maskedTckn } from "../../../../lib/tenants/tckn"
import type { CompanyRecord, NoteRecord, TenantRecord } from "../../../../modules/tenants/types"
import { NOTE_FIELDS } from "../../../../modules/tenants/types"
import { plansOf, tenantsOf } from "./params"

/** Staff members' names by user id (a note's author, an activity's actor); the address if unnamed. */
export async function staffNames(
  req: MedusaRequest,
  ids: readonly (string | null)[]
): Promise<Record<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === "string"))]
  if (wanted.length === 0) {
    return {}
  }
  const users = await req.scope
    .resolve(Modules.USER)
    .listUsers(
      { id: wanted },
      { select: ["id", "first_name", "last_name", "email"], take: wanted.length }
    )
  return Object.fromEntries(
    users.map((user) => [
      user.id,
      [user.first_name, user.last_name].filter(Boolean).join(" ") || user.email,
    ])
  )
}

/** A row without its shop: the ORM adds the relation (`tenant: { id }`) beside `tenant_id`. */
const bare = <T extends object>(row: T) => omit(row, "tenant_id", "tenant")

/** The company as staff see it: the TCKN masked, never sealed or in the clear. */
export function companyView(company: CompanyRecord | null) {
  if (!company) {
    return null
  }
  const { tckn_sealed, tckn_last4, ...fields } = bare(company)
  return { ...fields, tckn_masked: tckn_sealed ? maskedTckn(tckn_last4) : null }
}

async function notesOf(req: MedusaRequest, tenantId: string) {
  const notes = (await tenantsOf(req).listTenantNotes(
    { tenant_id: tenantId },
    { select: [...NOTE_FIELDS], order: { created_at: "DESC" }, take: 200 }
  )) as unknown as NoteRecord[]
  // Pinned first, newest first within each
  return [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned))
}

/** A shop in full (GET /admin/cp/tenants/:id): every part the detail page shows. */
export async function tenantDetail(
  req: MedusaRequest,
  tenant: TenantRecord,
  options: { maskContacts: boolean; fleet: boolean }
) {
  const service = tenantsOf(req)
  const plans = plansOf(req)
  const [
    company,
    contacts,
    domains,
    notes,
    plan,
    overrides,
    flagOverrides,
    document,
    version,
    backups,
    evidence,
  ] = await Promise.all([
    service.companyOf(tenant.id),
    service.contactsOf(tenant.id),
    service.domainsOf(tenant.id),
    notesOf(req, tenant.id),
    plans.planOf(tenant.id),
    plans.overridesOf(tenant.id),
    plans.featureOverridesOf(tenant.id),
    options.fleet ? fleetIn(req.scope).planDocumentSummary(tenant.id) : null,
    // Ek C18: what it runs and its target; why it was set, to the roles that set it
    tenantVersionOf(req.scope, tenant.id, {
      names: (ids) => staffNames(req, ids),
      showReason: options.fleet,
    }),
    // Audit 3.2: its "Son yedek"
    latestBackupViews(req.scope, [tenant.id]),
    // F16.11: whether "Kurulumu kaldır" may be offered (a shop being set up only)
    tenant.status === "provisioning" ? closureEvidence(req.scope, tenant.id) : null,
  ])
  const names = await staffNames(req, [
    tenant.created_by,
    ...notes.map((note) => note.author_id),
    ...overrides.map((each) => each.created_by),
    ...flagOverrides.map((each) => each.created_by),
  ])
  const nodeEnv = process.env["NODE_ENV"]
  return {
    tenant: {
      id: tenant.id,
      slug: tenant.slug,
      shop_no: tenant.shop_no,
      // Where its owner signs in (adr/0091 addendum 2026-12-02 §1), shown beside the number
      panel_hostname: panelHostname(tenant.slug, parseEnv().PLATFORM_DOMAIN),
      name: tenant.name,
      status: tenant.status,
      status_changed_at: tenant.status_changed_at,
      sector_pack: tenant.sector_pack,
      sector_pack_version: tenant.sector_pack_version,
      sector_pack_applied_at: tenant.sector_pack_applied_at,
      preset: tenant.preset,
      preset_version: tenant.preset_version,
      preset_applied_at: tenant.preset_applied_at,
      created_at: tenant.created_at,
      created_by: tenant.created_by ? (names[tenant.created_by] ?? null) : null,
      // Ek C16: its oldest open charge's day, else its next renewal
      next_payment_on:
        (await billingIn(req.scope).nextPayments([tenant.id])).get(tenant.id) ?? null,
    },
    // F16.11: its closing; "Kalıcı sil" opens at `retain_until`
    closure: {
      closed_at: tenant.closed_at,
      retain_until: tenant.retain_until,
      purged_at: tenant.purged_at,
      removable: evidence ? removalProblem(tenant, evidence) === null : false,
    },
    company: companyView(company),
    contacts: contacts.map((contact) =>
      options.maskContacts
        ? {
            ...bare(contact),
            email: maskEmail(contact.email),
            phone: contact.phone ? maskPhone(contact.phone) : null,
          }
        : bare(contact)
    ),
    // F16.7: a custom domain with the DNS records its owner is to publish
    domains: domains.map((domain) => domainView(bare(domain))),
    notes: notes.map((note) => ({
      ...bare(note),
      author: note.author_id ? (names[note.author_id] ?? null) : null,
    })),
    package: plan,
    overrides: overrides.map((each) => ({
      ...bare(each),
      created_by: each.created_by ? (names[each.created_by] ?? null) : null,
    })),
    limits: effectiveLimits(plan?.limits ?? null, overrides),
    // Ek C9: the platform flags as the shop's document carries them, and its exceptions
    platform_flags: platformFlags(nodeEnv).map(({ key, default: value }) => ({
      key,
      default: value,
    })),
    feature_overrides: flagOverrides.map((each) => ({
      ...bare(each),
      created_by: each.created_by ? (names[each.created_by] ?? null) : null,
    })),
    features: effectiveFlags(plan?.features ?? null, flagOverrides, new Date(), nodeEnv),
    // What the shop was last told and whether it took it: the roles that run shops only
    plan_document: options.fleet
      ? { ...document, issued: document !== null, push_target: tenant.api_base_url }
      : undefined,
    version,
    backup: backups.get(tenant.id) ?? null,
  }
}
