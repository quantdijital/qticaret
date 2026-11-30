import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { syncMailboxesNow } from "../../../../../../lib/mailbox/tenant-sync"
import { mailboxIn } from "../../../../../../workflows/modules"
import { noteAuditChanges } from "../../../../../http/audit"
import { shopOf } from "../../../ai/shops"
import { actorOf, paramOf } from "../../../tenants/params"
import { mailboxOrderView } from "../../validators"
import type { PostMailboxOrderPaidType } from "../../validators"

/**
 * POST /admin/cp/mailbox-orders/:id/paid (owner, step-up; docs/27 M7): a
 * pending request marked paid; its mailboxes count for the shop from now
 * (each a monthly fee). Marked twice it answers `applied: false`; a
 * cancelled one is `cp.mailbox_order_closed`. The audit row names the
 * shop, the count and the monthly amount.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostMailboxOrderPaidType>,
  res: MedusaResponse
): Promise<void> {
  const done = await mailboxIn(req.scope).decideOrder({
    orderId: paramOf(req, "id"),
    to: "paid",
    actor: actorOf(req),
    method: req.validatedBody.method,
    reference: req.validatedBody.reference ?? null,
    now: new Date(),
  })
  // Its places on the allowance: mailboxes past it before work again (docs/27 M7 kalan 7)
  const fitted = done.applied ? await syncMailboxesNow(req.scope, done.order.tenant_id) : null
  noteAuditChanges(req, {
    mailbox_order: {
      tenant_id: done.order.tenant_id,
      to: "paid",
      applied: done.applied,
      ...(fitted ? { mailboxes_changed: fitted.changed, mailboxes_failed: fitted.failed } : {}),
      count: done.order.count,
      monthly_amount: done.order.count * done.order.unit_price,
      method: done.order.method,
    },
  })
  res.json({
    applied: done.applied,
    order: mailboxOrderView(done.order, await shopOf(req, done.order.tenant_id)),
  })
}
