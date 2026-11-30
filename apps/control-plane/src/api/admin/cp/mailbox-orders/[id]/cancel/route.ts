import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { syncMailboxesNow } from "../../../../../../lib/mailbox/tenant-sync"
import { mailboxIn } from "../../../../../../workflows/modules"
import { noteAuditChanges } from "../../../../../http/audit"
import { shopOf } from "../../../ai/shops"
import { actorOf, paramOf } from "../../../tenants/params"
import { mailboxOrderView } from "../../validators"
import type { PostMailboxOrderCancelType } from "../../validators"

/**
 * POST /admin/cp/mailbox-orders/:id/cancel (owner, step-up; docs/27 M7): a
 * pending request cancelled, or a paid one ended (its places leave the
 * shop's allowance; mailboxes past it are not deleted: the newest stop,
 * `over_quota`, docs/27 M7 kalan 7). The audit row names the shop, how
 * many mailboxes changed and keeps the optional note why.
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
  // Its places off the allowance: the newest mailboxes past it stop (docs/27 M7 kalan 7)
  const fitted = done.applied ? await syncMailboxesNow(req.scope, done.order.tenant_id) : null
  const note = req.validatedBody.note ?? null
  noteAuditChanges(req, {
    mailbox_order: {
      tenant_id: done.order.tenant_id,
      to: "cancelled",
      applied: done.applied,
      ...(fitted ? { mailboxes_changed: fitted.changed, mailboxes_failed: fitted.failed } : {}),
      count: done.order.count,
      ...(note === null ? {} : { note }),
    },
  })
  res.json({
    applied: done.applied,
    order: mailboxOrderView(done.order, await shopOf(req, done.order.tenant_id)),
  })
}
