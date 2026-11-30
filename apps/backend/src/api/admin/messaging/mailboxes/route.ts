import type {
  AuthenticatedMedusaRequest,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MAILBOX_REFUSALS } from "@qticaret/types/control-plane"
import type { MailboxAction } from "@qticaret/types/control-plane"
import { changeMailboxes, mailboxesView } from "../../../../lib/control-plane/mailboxes"
import type { MailboxesResult } from "../../../../lib/control-plane/mailboxes"
import { AUDIT_RESULT } from "../../../http/audit/notes"
import { rejectRequest } from "../../../http/reject"
import type { AdminPostMailboxType } from "./validators"

/**
 * /admin/messaging/mailboxes (docs/27 M7): Ayarlar > E-posta > Kurumsal
 * e-posta. GET: the shop's mailboxes as the control plane keeps them;
 * `{ available: false }` when it cannot say, `{ available: true,
 * mailboxes: null }` when they are not offered here. POST: one change,
 * passed on signed (the control plane decides: MX, rights, names) and
 * answered with the new view and, when the platform made it, the password
 * once. Owner and admin read, the owner changes (`permission-rules.ts`);
 * closed to support sessions. The audit keeps the change's kind, never a
 * password or an address.
 */

function answer(req: MedusaRequest, res: MedusaResponse, result: MailboxesResult): void {
  res.setHeader("Cache-Control", "no-store")
  if (result.kind === "view") {
    res.json({ available: true, mailboxes: result.view, password_once: result.passwordOnce })
    return
  }
  if (result.kind === "refused") {
    const { status, message } = MAILBOX_REFUSALS[result.reason]
    rejectRequest(req, res, status, { type: "not_allowed", message }, `mailbox.${result.reason}`)
    return
  }
  const { message } = MAILBOX_REFUSALS.unavailable
  rejectRequest(req, res, 503, { type: "unexpected_state", message }, "mailbox.unavailable")
}

/** The checked body as the contract's action; the requester is the session's staff member. */
export function mailboxActionOf(body: AdminPostMailboxType, actorId: string): MailboxAction {
  switch (body.action) {
    case "create":
      return {
        action: "create",
        local_part: body.local_part ?? "",
        name: body.name ?? "",
        password: body.password ?? null,
      }
    case "reset_password":
      return {
        action: "reset_password",
        mailbox_id: body.mailbox_id ?? "",
        password: body.password ?? null,
      }
    case "delete":
      return { action: "delete", mailbox_id: body.mailbox_id ?? "" }
    case "order":
      return { action: "order", count: body.count ?? 0, requested_by: actorId.slice(0, 64) }
    case "enable":
    case "check":
    case "disable":
      return { action: body.action }
  }
}

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const result = await mailboxesView()
  if (result.kind !== "view") {
    res.setHeader("Cache-Control", "no-store")
    res.json({ available: false })
    return
  }
  answer(req, res, result)
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostMailboxType>,
  res: MedusaResponse
): Promise<void> {
  const action = mailboxActionOf(req.validatedBody, req.auth_context.actor_id)
  res.locals[AUDIT_RESULT] = { action: action.action }
  answer(req, res, await changeMailboxes(action))
}
