import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MAILBOX_REFUSALS, mailboxActionSchema } from "@qticaret/types/control-plane"
import type { MailboxRefusal } from "@qticaret/types/control-plane"
import { changeMailboxes } from "../../../../../lib/mailbox/change"
import { mailboxSetup } from "../../../../../lib/mailbox/env"
import { mailboxView } from "../../../../../lib/mailbox/view"
import { tenantCallerOf } from "../../../../http/tenant-api"

/**
 * /tenant-api/v1/email/mailboxes (a shop, signed; docs/27 M7). GET: the
 * shop's mailboxes view (`{ mailboxes: null }`: not offered here). POST:
 * one change (strict body, `mailboxActionSchema`): mailboxes on or off,
 * the MX read again, a mailbox made, its password changed, removed, more
 * asked for. Answers the view after the change and a password made here
 * once (`password_once`), or a refusal by key (`MAILBOX_REFUSALS`). A
 * typed password never comes back.
 */

function refuse(res: MedusaResponse, reason: MailboxRefusal): void {
  const { status, message } = MAILBOX_REFUSALS[reason]
  res.status(status).json({ type: "not_allowed", message })
}

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = tenantCallerOf(req)
  res.setHeader("Cache-Control", "no-store")
  if (!caller) {
    res.status(401).json({ type: "unauthorized", message: "signature.invalid" })
    return
  }
  res.status(200).json({ mailboxes: await mailboxView(req.scope, caller.tenantId, mailboxSetup()) })
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = tenantCallerOf(req)
  res.setHeader("Cache-Control", "no-store")
  if (!caller) {
    res.status(401).json({ type: "unauthorized", message: "signature.invalid" })
    return
  }
  const body = mailboxActionSchema.safeParse(req.body)
  if (!body.success) {
    refuse(res, "invalid")
    return
  }
  const outcome = await changeMailboxes(req.scope, caller.tenantId, body.data)
  if (outcome.kind === "refused") {
    refuse(res, outcome.reason)
    return
  }
  const view = await mailboxView(req.scope, caller.tenantId, mailboxSetup())
  if (!view) {
    refuse(res, "unavailable")
    return
  }
  res.status(200).json({ view, password_once: outcome.passwordOnce })
}
