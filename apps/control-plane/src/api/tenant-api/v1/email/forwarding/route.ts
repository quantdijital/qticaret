import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { EmailForwardingRefusal } from "@qticaret/types/control-plane"
import {
  EMAIL_FORWARDING_REFUSALS,
  emailForwardingActionSchema,
} from "@qticaret/types/control-plane"
import { emailForwardingView } from "../../../../../lib/email-forwarding/view"
import { withMailDomainLock } from "../../../../../lib/mailbox/lock"
import { emailForwardingChangeWorkflow } from "../../../../../workflows/email/forwarding"
import { tenantCallerOf } from "../../../../http/tenant-api"

/**
 * /tenant-api/v1/email/forwarding (a shop, signed; docs/27 M6). GET: the
 * shop's forwarding view (targets masked). POST: one change (strict body,
 * `emailForwardingActionSchema`): on/off and catch-all, add a target (a
 * code is e-mailed to it), type its code, send it again, remove a target,
 * add or remove a route. Answers the view after the change, or a refusal
 * by key (`EMAIL_FORWARDING_REFUSALS`).
 */

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = tenantCallerOf(req)
  res.setHeader("Cache-Control", "no-store")
  if (!caller) {
    res.status(401).json({ type: "unauthorized", message: "signature.invalid" })
    return
  }
  res.status(200).json(await emailForwardingView(req.scope, caller.tenantId))
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = tenantCallerOf(req)
  res.setHeader("Cache-Control", "no-store")
  if (!caller) {
    res.status(401).json({ type: "unauthorized", message: "signature.invalid" })
    return
  }
  const body = emailForwardingActionSchema.safeParse(req.body)
  if (!body.success) {
    const { status, message } = EMAIL_FORWARDING_REFUSALS.invalid
    res.status(status).json({ type: "invalid_data", message })
    return
  }
  let refusal: EmailForwardingRefusal | null
  try {
    const run = () =>
      emailForwardingChangeWorkflow(req.scope).run({
        input: { tenant_id: caller.tenantId, action: body.data },
      })
    // docs/27 M7 review D6: turning forwarding on waits for the shop's mailboxes being turned
    // on. PR #582 review D-2: every change does, so two of the shop's changes (on/off, a code
    // e-mail's association) never interleave around the forwarding tenant's association
    ;({
      result: { refusal },
    } = await withMailDomainLock(req.scope, caller.tenantId, run))
  } catch {
    // The code e-mail SES refused (its error may quote the address): nothing kept
    refusal = "unavailable"
  }
  if (refusal) {
    const { status, message } = EMAIL_FORWARDING_REFUSALS[refusal]
    res.status(status).json({ type: "not_allowed", message })
    return
  }
  res.status(200).json(await emailForwardingView(req.scope, caller.tenantId))
}
