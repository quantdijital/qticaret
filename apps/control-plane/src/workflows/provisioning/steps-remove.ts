import { removeEdge } from "../../lib/domains/edge"
import type { EdgeRemoval } from "../../lib/domains/edge"
import { edgeClient } from "../../lib/domains/edge-env"
import { ProvisioningError } from "../../lib/provisioning/provisioner"
import { billingIn, fleetIn, provisioningIn, supportDeskIn, tenantsIn, vaultIn } from "../modules"
import { provisionStep } from "./step"

const ids = (rows: { id: string }[]) => rows.map((row) => row.id)

/**
 * "Kurulumu kaldır" and "Kalıcı sil" 5 (F16.11, docs/kvkk-envanter.md §5):
 * what the control plane held for the shop's running, gone: its domains
 * (their names free again), keys, plan documents, monitoring, target
 * release, runtime secrets and their escrow; its contacts, notes and
 * support requests and their images (personal data kept "while the shop is our customer"). Kept: the
 * record itself (closed, with when its data went), its status history,
 * runs and audit rows, its subscription, charges and AI credit ledger
 * (financial evidence) and, when it was ever charged, its company (the
 * invoice's addressee). A setup removed moves to `closed`.
 */
export const removeRecordsStep = provisionStep("remove_records", async (input, container) => {
  const id = input.tenant_id
  const tenants = tenantsIn(container)
  const fleet = fleetIn(container)
  const vault = vaultIn(container)
  const tenant = await tenants.tenantOf(id)
  // Checked at the run's start; a status moved since (never by a reopening: it waits for runs)
  if (tenant.status !== "provisioning" && tenant.status !== "closed") {
    throw new ProvisioningError("provisioning.tenant_status")
  }
  const [domains, contacts, notes, company, charges] = await Promise.all([
    tenants.listTenantDomains(
      { tenant_id: id },
      { select: ["id", "hostname", "verification", "edge_hostname_id"] }
    ),
    tenants.listTenantContacts({ tenant_id: id }, { select: ["id"] }),
    tenants.listTenantNotes({ tenant_id: id }, { select: ["id"] }),
    tenants.listTenantCompanies({ tenant_id: id }, { select: ["id"] }),
    billingIn(container).listCharges({ tenant_id: id }, { select: ["id"], take: 1 }),
  ])
  // Their custom hostnames on Cloudflare for SaaS first: none may go on proxying a
  // name the shop no longer holds (the step fails, and runs again, while Cloudflare refuses)
  const edge = edgeClient()
  if (edge) {
    for (const domain of domains as (EdgeRemoval & { id: string })[]) {
      await removeEdge(edge, domain).catch(() => {
        throw new ProvisioningError("provisioning.edge_cleanup_failed")
      })
    }
  }
  await tenants.deleteTenantDomains(ids(domains))
  await tenants.deleteTenantContacts(ids(contacts))
  await tenants.deleteTenantNotes(ids(notes))
  if (charges.length === 0) {
    await tenants.deleteTenantCompanies(ids(company))
  }
  await fleet.deleteTenantKeys(
    ids(await fleet.listTenantKeys({ tenant_id: id }, { select: ["id"] }))
  )
  await fleet.deletePlanDocuments(
    ids(await fleet.listPlanDocuments({ tenant_id: id }, { select: ["id"] }))
  )
  const supportRequests = await supportDeskIn(container).forgetTenant(id)
  await fleet.forgetMonitoring(id)
  await fleet.forgetTarget(id)
  await vault.deleteSecretRecords(
    ids(await vault.listSecretRecords({ owner: id }, { select: ["id"] }))
  )
  await vault.deleteSecretEscrows(
    ids(await vault.listSecretEscrows({ tenant_id: id }, { select: ["id"] }))
  )
  const now = new Date()
  if (tenant.status === "provisioning") {
    const run = await provisioningIn(container).runOf(id, input.run_id)
    await tenants.changeStatus(id, "closed", {
      reason_code: "setup_removed",
      actor: run.requested_by ?? "system",
      from: ["provisioning"],
    })
  }
  await tenants.updateTenants({
    id,
    closed_at: tenant.closed_at ?? now,
    retain_until: tenant.retain_until ?? now,
    purged_at: now,
  })
  return {
    status: "succeeded",
    created: false,
    output: {
      domains: domains.length,
      contacts: contacts.length,
      notes: notes.length,
      support_requests: supportRequests,
      company_kept: charges.length > 0 && company.length > 0,
    },
  }
})
