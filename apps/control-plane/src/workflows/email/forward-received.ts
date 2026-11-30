import type { Logger } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import { FORWARD_MAX_BYTES, forwardingSetup } from "../../lib/email-forwarding/env"
import { forwardReceived } from "../../lib/email-forwarding/forward"
import type { ForwardOutcome } from "../../lib/email-forwarding/forward"
import { receiptOf } from "../../lib/email-forwarding/inbound"
import { forwardStoreIn } from "../../lib/email-forwarding/store"

/**
 * A message SES received, forwarded (docs/27 M6; `lib/email-forwarding/forward.ts`).
 * One step: each target's send is claimed once and its claim given back
 * when SES refuses it, so the step needs no compensation of its own; a
 * failure leaves the message in the bucket and the hook answers 500 (SNS
 * tries again, the claims of what went keep it from going twice).
 */

const forwardStep = createStep(
  "cp-email-forward-received",
  async (input: { message: string }, { container }) => {
    const setup = forwardingSetup()
    const notification = receiptOf(input.message)
    if (!setup || !notification) {
      return new StepResponse<ForwardOutcome | null>(null)
    }
    const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
    const outcome = await forwardReceived(
      {
        store: forwardStoreIn(container),
        ses: setup.relay.ses,
        bucket: setup.bucket,
        bucketName: setup.bucketName,
        configurationSet: setup.configurationSet,
        tenantName: setup.tenantName,
        dailyCap: setup.dailyCap,
        maxBytes: FORWARD_MAX_BYTES,
        now: new Date(),
        warn: (event, fields) => {
          logger.warn(`${event} ${JSON.stringify(fields)}`)
        },
      },
      notification
    )
    return new StepResponse<ForwardOutcome | null>(outcome)
  }
)

export const forwardReceivedWorkflow = createWorkflow(
  { name: "cp-email-forward-received", store: false },
  (input: WorkflowData<{ message: string }>) => new WorkflowResponse(forwardStep(input))
)
