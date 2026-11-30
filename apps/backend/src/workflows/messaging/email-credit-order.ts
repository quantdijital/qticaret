import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import type { EmailCreditOrder } from "@qticaret/types/control-plane"
import { requestEmailCreditOrder } from "../../lib/control-plane/email-credits"
import { ConflictError, RetryableError } from "../../lib/errors"

export interface EmailCreditOrderInput {
  pack_id: string
  /** The asking user's id: the control plane keeps it as who asked, never an e-mail. */
  user_id: string
}

/**
 * "Ek paket al" (docs/27 M2): a top-up request for one of the e-mail packs
 * the platform offers, opened on the control plane the way an AI credit
 * pack is (adr/0085 K11); staff mark it paid. An open request already
 * there and a pack no longer offered come back as their keys, any other
 * failure as `email_credits.unavailable`.
 */
export async function requestEmailCredits(input: EmailCreditOrderInput): Promise<EmailCreditOrder> {
  const result = await requestEmailCreditOrder({
    packId: input.pack_id,
    requestedBy: input.user_id,
  })
  if (result.kind === "open") {
    throw new ConflictError("email_credits.order_open")
  }
  if (result.kind === "pack_unknown") {
    throw new ConflictError("email_credits.pack_unknown")
  }
  if (result.kind === "unavailable") {
    throw new RetryableError("email_credits.unavailable")
  }
  return result.order
}

/** The workflow's one step, the external call: nothing after it can fail and undo it. */
const requestEmailCreditOrderStep = createStep(
  "email-credits-request-order",
  async (input: EmailCreditOrderInput) => new StepResponse(await requestEmailCredits(input)),
  // A request opened is no payment: the platform's staff cancel one, the shop cannot
  () => Promise.resolve()
)

export const requestEmailCreditOrderWorkflow = createWorkflow(
  "email-credits-request-order",
  (input: EmailCreditOrderInput) => new WorkflowResponse(requestEmailCreditOrderStep(input))
)
