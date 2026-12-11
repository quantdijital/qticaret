import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { codeSummary } from "@qticaret/server-kit"
import { checkStaffDirectory } from "../../../../lib/app-entry/directory"
import { CP_AUDIT_MODULE } from "../../../../modules/cp-audit"
import type CpAuditModuleService from "../../../../modules/cp-audit/service"
import { replaceStaffDirectoryWorkflow } from "../../../../workflows/app-entry/staff-directory"
import { loggerOf } from "../../../http/request"
import { signedBodyOf, tenantCallerOf } from "../../../http/tenant-api"

/**
 * PUT /tenant-api/v1/staff-directory (a shop, signed; adr/0094 Ek
 * 2026-12-11 §5): the shop's staff e-mails, the whole set, hourly and when
 * its staff change. The guard checked the signature over these exact
 * bytes (and spent the nonce); here the report is held to the contract,
 * to the signer's own shop and to a fresh time (directory.ts), its
 * addresses become keyed hashes, and the shop's set is replaced: 200
 * `{ stored: true }`; 409 `staff_directory.out_of_order` when a later
 * report is already held. Only the signing shop's own set: its id comes
 * from the signature. A change is audited by counts only.
 */
export async function PUT(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = tenantCallerOf(req)
  res.setHeader("Cache-Control", "no-store")
  if (!caller) {
    // The guard always runs first; this is the closed default if it ever did not
    res.status(401).json({ type: "unauthorized", message: "signature.invalid" })
    return
  }
  const checked = checkStaffDirectory(signedBodyOf(req), caller.tenantId, new Date())
  if (!checked.ok) {
    res.status(checked.status).json({
      type: checked.status === 403 ? "not_allowed" : "invalid_data",
      message: checked.message,
    })
    return
  }
  const { result } = await replaceStaffDirectoryWorkflow(req.scope).run({
    input: {
      tenant_id: caller.tenantId,
      email_hashes: checked.emailHashes,
      reported_at: checked.reportedAt,
    },
  })
  if (!result.replaced) {
    res.status(409).json({ type: "conflict", message: "staff_directory.out_of_order" })
    return
  }
  if (result.shared > 0) {
    // A shop naming addresses already another shop's staff: the one-step sign-in
    // sends such an address's password here too (adr/0094 Ek 2026-12-11b §2)
    loggerOf(req)?.warn(
      `cp.staff_directory.shared_addresses ${JSON.stringify({
        tenant_id: caller.tenantId,
        shared: result.shared,
        added: result.added,
      })}`
    )
  }
  if (result.added > 0 || result.removed > 0) {
    await req.scope
      .resolve<CpAuditModuleService>(CP_AUDIT_MODULE)
      .record({
        kind: "system",
        action: "cp.staff_directory.updated",
        actor_type: "tenant",
        actor_id: caller.tenantId,
        resource_type: "tenant",
        resource_id: caller.tenantId,
        changes: {
          added: result.added,
          removed: result.removed,
          shared: result.shared,
          total: checked.emailHashes.length,
        },
      })
      .catch((error: unknown) => {
        loggerOf(req)?.error(`cp.audit_write_failed ${JSON.stringify({ err: codeSummary(error) })}`)
      })
  }
  res.json({ stored: true })
}
