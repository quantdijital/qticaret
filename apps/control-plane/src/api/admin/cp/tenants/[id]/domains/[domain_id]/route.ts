import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { requestEdgeMapsSync } from "../../../../../../../lib/domains/edge-maps-sync"
import { reissuePlanDocuments } from "../../../../../../../lib/fleet/reissue"
import { EDGE_UNAVAILABLE } from "../../../../../../../workflows/tenants/domain-edge"
import { removeDomainWorkflow } from "../../../../../../../workflows/tenants/tenant-domains"
import { noteAuditChanges } from "../../../../../../http/audit"
import { paramOf, tenantParam } from "../../../params"

const messageOf = (error: unknown): string =>
  typeof error === "object" && error !== null && "message" in error ? String(error.message) : ""

/**
 * DELETE /admin/cp/tenants/:id/domains/:domain_id (owner, operator): a
 * custom domain removed (step-up: a live storefront's address may go);
 * the platform's subdomain is kept always and, if the removed one was
 * primary, becomes primary again. The shop's plan document follows. With
 * Cloudflare for SaaS its custom hostname goes too; Cloudflare not taking
 * it answers 503 `cp.edge_unavailable` and the domain stays.
 */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const tenant = await tenantParam(req)
  const removal = removeDomainWorkflow(req.scope).run({
    input: { tenant_id: tenant.id, domain_id: paramOf(req, "domain_id") },
  })
  let result: Awaited<typeof removal>["result"]
  try {
    result = (await removal).result
  } catch (error) {
    if (messageOf(error) === EDGE_UNAVAILABLE) {
      res.status(503).json({ type: "unavailable", message: EDGE_UNAVAILABLE })
      return
    }
    throw error
  }
  noteAuditChanges(req, { domain: { from: result.hostname, to: null } })
  await reissuePlanDocuments(req.scope, [tenant.id])
  requestEdgeMapsSync(req.scope)
  res.json({ id: result.id, deleted: true })
}
