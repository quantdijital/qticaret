import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { requestEdgeMapsSync } from "../../../../../../../../lib/domains/edge-maps-sync"
import { reissuePlanDocuments } from "../../../../../../../../lib/fleet/reissue"
import { checkDomainWorkflow } from "../../../../../../../../workflows/tenants/domain-check"
import { EDGE_UNAVAILABLE } from "../../../../../../../../workflows/tenants/domain-edge"
import { noteAuditChanges } from "../../../../../../../http/audit"
import { paramOf, tenantParam } from "../../../../params"

const messageOf = (error: unknown): string =>
  typeof error === "object" && error !== null && "message" in error ? String(error.message) : ""

/**
 * POST /admin/cp/tenants/:id/domains/:domain_id/check (owner, operator):
 * "Doğrula": the custom domain's TXT proof and routing asked of DNS now
 * (F16.7). Only DNS is asked, bounded in time; nothing connects to the
 * host. Once proved, the shop's plan document carries it. With Cloudflare
 * for SaaS its custom hostname is made or read, and a stalled validation
 * restarted; Cloudflare failing to remove the hostname of a domain taken
 * back answers 503 `cp.edge_unavailable` (the domain stays as it was).
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const tenant = await tenantParam(req)
  const check = checkDomainWorkflow(req.scope).run({
    input: { tenant_id: tenant.id, domain_id: paramOf(req, "domain_id"), manual: true },
  })
  let result: Awaited<typeof check>["result"]
  try {
    result = (await check).result
  } catch (error) {
    if (messageOf(error) === EDGE_UNAVAILABLE) {
      res.status(503).json({ type: "unavailable", message: EDGE_UNAVAILABLE })
      return
    }
    throw error
  }
  noteAuditChanges(req, {
    domain_check: { host: result.hostname, from: result.from, to: result.to },
  })
  if (result.proof_changed) {
    await reissuePlanDocuments(req.scope, [tenant.id])
    requestEdgeMapsSync(req.scope)
  }
  res.json({
    domain: { id: result.id, verification: result.to, verification_error: result.error },
  })
}
