import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { parseEnv } from "../../../../../../lib/env"
import { provisioningIn } from "../../../../../../workflows/modules"
import { tenantParam } from "../../params"
import { staffNames } from "../../views"
import { imagesView, runView, startFromRequest } from "../../provisioning"

/**
 * GET /admin/cp/tenants/:id/provisioning (owner, operator): the shop's
 * setup runs, newest first, the latest with its steps, which
 * provisioner this control plane has (null: none, nothing can be started)
 * and, F16, the images the shop runs and ran before (null: not recorded).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const tenant = await tenantParam(req)
  const runs = provisioningIn(req.scope)
  const list = await runs.runsOf(tenant.id)
  const latest = list[0] ? await runs.runOf(tenant.id, list[0].id) : null
  const images = await runs.imagesOf(tenant.id)
  const names = await staffNames(
    req,
    list.map((run) => run.requested_by)
  )
  res.setHeader("Cache-Control", "no-store")
  res.json({
    provisioner: parseEnv().CP_PROVISIONER ?? null,
    latest: latest ? runView(latest, names) : null,
    runs: list.map((run) => runView(run, names)),
    images: images ? imagesView(images) : null,
  })
}

/**
 * POST /admin/cp/tenants/:id/provisioning (owner, operator, step-up): the
 * shop set up, or set up again after a failure (adr/0061 §6.2: from the
 * start, skipping what exists). 202 with the run; its steps follow on GET.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await startFromRequest(req, res, "create")
}
