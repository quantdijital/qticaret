import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type {
  AdminLegacyOrderArchiveResponse,
  AdminLegacyOrderIdsResponse,
} from "@qticaret/types/legacy-orders" with { "resolution-mode": "import" }
import { legacyArchiveIds, legacyArchivePage } from "../../../lib/migration/legacy-order-archive"
import type { AdminGetLegacyOrdersType } from "./validators"

/**
 * GET /admin/legacy-orders (adr/0042 §4): every order from the shop's old
 * platform, every customer's and the guests', newest first, for the
 * panel's Siparişler > Önceki platform; erased ones included, naming
 * nobody. A read-only archive, never orders of this shop. Who may: every
 * staff role that reads customers and orders (`guardStaffRoles`, as the
 * customer page's list); each read is audited (`SENSITIVE_READS`) but the
 * ids-only one (`fields=id`).
 */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, AdminGetLegacyOrdersType>,
  res: MedusaResponse<AdminLegacyOrderArchiveResponse | AdminLegacyOrderIdsResponse>
): Promise<void> {
  const { limit, offset, q, status } = req.validatedQuery as AdminGetLegacyOrdersType
  res.setHeader("Cache-Control", "no-store")
  // Read as the audit layer reads it (the raw query), so an unrecorded read is never a full one
  if ((req.query as Record<string, unknown>)["fields"] !== undefined) {
    const { ids, count } = await legacyArchiveIds(req.scope, { limit, offset })
    res.json({ legacy_orders: ids.map((id) => ({ id })), count, limit, offset })
    return
  }
  const { rows, count } = await legacyArchivePage(req.scope, { q, status, limit, offset })
  res.json({ legacy_orders: rows, count, limit, offset })
}
