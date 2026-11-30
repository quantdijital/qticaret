import type {
  AuthenticatedMedusaRequest,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { EMAIL_FORWARDING_REFUSALS } from "@qticaret/types/control-plane"
import type { EmailForwardingAction } from "@qticaret/types/control-plane"
import {
  changeEmailForwarding,
  emailForwardingView,
} from "../../../../lib/control-plane/email-forwarding"
import type { EmailForwardingResult } from "../../../../lib/control-plane/email-forwarding"
import { AUDIT_RESULT } from "../../../http/audit/notes"
import { rejectRequest } from "../../../http/reject"
import type { AdminPostEmailForwardingType } from "./validators"

/**
 * /admin/messaging/email-forwarding (docs/27 M6): Ayarlar > E-posta >
 * Yönlendirmeler. GET: the shop's forwarding as the control plane keeps
 * it (targets masked); `{ available: false }` when it cannot say. POST:
 * one change, passed on signed (the control plane decides: MX, codes,
 * limits, loops) and answered with the new view or the refusal's key.
 * Owner and admin read, the owner changes (`permission-rules.ts`); closed
 * to support sessions. The audit keeps the change's kind, never an address.
 */

function answer(req: MedusaRequest, res: MedusaResponse, result: EmailForwardingResult): void {
  res.setHeader("Cache-Control", "no-store")
  if (result.kind === "view") {
    res.json({ available: true, ...result.view })
    return
  }
  if (result.kind === "refused") {
    const { status, message } = EMAIL_FORWARDING_REFUSALS[result.reason]
    rejectRequest(
      req,
      res,
      status,
      { type: "not_allowed", message },
      `email_forwarding.${result.reason}`
    )
    return
  }
  const { message } = EMAIL_FORWARDING_REFUSALS.unavailable
  rejectRequest(
    req,
    res,
    503,
    { type: "unexpected_state", message },
    "email_forwarding.unavailable"
  )
}

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const result = await emailForwardingView()
  if (result.kind !== "view") {
    res.setHeader("Cache-Control", "no-store")
    res.json({ available: false })
    return
  }
  answer(req, res, result)
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostEmailForwardingType>,
  res: MedusaResponse
): Promise<void> {
  const action = req.validatedBody as EmailForwardingAction
  res.locals[AUDIT_RESULT] = { action: action.action }
  answer(req, res, await changeEmailForwarding(action))
}
