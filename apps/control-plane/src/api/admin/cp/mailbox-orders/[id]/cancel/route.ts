import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { mailboxIn } from "../../../../../../workflows/modules"
import { noteAuditChanges } from "../../../../../http/audit"
import { shopOf } from "../../../ai/shops"
import { actorOf, paramOf } from "../../../tenants/params"
import { mailboxOrderView } from "../../validators"
import type { PostMailboxOrderCancelType } from "../../validators"

/**
 * POST /admin/cp/mailbox-orders/:id/cancel (owner, step-up; docs/27 M7): a
 * pending request cancelled, or a paid one ended (its places leave the
 * shop's allowance; mailboxes already made stay, no new one is made past
 * it). The audit row names the shop and keeps the optional note why.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostMailboxOrderCancelType>,
  res: MedusaResponse
): Promise<void> {
  const done = await mailboxIn(req.scope).decideOrder({
    orderId: paramOf(req, "id"),
    to: "cancelled",
    actor: actorOf(req),
    now: new Date(),
  })
  const note = req.validatedBody.note ?? null
  noteAuditChanges(req, {
    mailbox_order: {
      tenant_id: done.order.tenant_id,
      to: "cancelled",
      applied: done.applied,
      count: done.order.count,
      ...(note === null ? {} : { note }),
    },
  })
  res.json({
    applied: done.applied,
    order: mailboxOrderView(done.order, await shopOf(req, done.order.tenant_id)),
  })
}
