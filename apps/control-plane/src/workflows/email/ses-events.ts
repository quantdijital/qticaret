import type { Logger } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import { forwardingTenantName } from "../../lib/email-forwarding/env"
import { emailRelaySetup } from "../../lib/email-relay/env"
import { resumedStatus } from "../../lib/email-relay/events"
import type { SesEventAction } from "../../lib/email-relay/events"
import { emailAddressHash } from "../../lib/email-relay/store"
import { applyForwardStop } from "../../lib/email-forwarding/stops"
import { emailSendingIn } from "../modules"
import { forwardStopDepsIn } from "./forward-stops"

/**
 * SES's events as the relay keeps them (docs/27 M1): an address suppressed
 * for its shop (its hash), a tenant's sender paused or sending again, a
 * forward's target stopped for its shop (`forward-stops.ts`), a relayed
 * send whose answer never came settled with SES's id. Each
 * write is idempotent (SNS may deliver a message twice), so nothing is
 * undone. Logs name the shop and the kind, never an address.
 */

export interface SesEventsInput {
  actions: SesEventAction[]
}

const applyStep = createStep(
  "cp-email-ses-events",
  async (input: SesEventsInput, { container }) => {
    const sending = emailSendingIn(container)
    const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
    let applied = 0
    const stops = forwardStopDepsIn(container)
    for (const action of input.actions) {
      if (action.kind === "forward_stop") {
        // PR #582 review O-1, O-2: the shop's target stopped, its forwarding off past the limit
        await applyForwardStop(stops, action, new Date())
        applied += 1
        continue
      }
      if (action.kind === "settle") {
        // An SES event names the claim: SES took it, so an unknown send is known sent
        if (await sending.settleFromEvent(action)) {
          logger.info(`cp.email_relay_settled ${JSON.stringify({ tenant_id: action.tenantId })}`)
          applied += 1
        }
        continue
      }
      if (action.kind === "suppress") {
        await sending.suppress({
          tenantId: action.tenantId,
          addressHash: emailAddressHash(action.address),
          reason: action.reason,
        })
        applied += 1
        continue
      }
      const [sender] = await sending.listEmailSenders(
        { ses_tenant_name: action.sesTenantName },
        { take: 1 }
      )
      if (!sender) {
        if (action.sesTenantName === forwardingTenantName()) {
          // docs/27 M6 O5: every shop's forwards stop (or go again); for us, no shop is paused
          logger.error(`cp.email_forwarding_tenant_${action.kind}`)
        }
        continue
      }
      if (action.kind === "pause") {
        await sending.updateEmailSenders({
          id: sender.id,
          status: "paused",
          paused_cause: action.cause,
        })
        logger.warn(`cp.email_sender_paused ${JSON.stringify({ tenant_id: sender.tenant_id })}`)
      } else if (sender.status === "paused") {
        // Review: back to what SES says of its domain, never `verified` on trust
        const status = await resumedStatus(emailRelaySetup()?.ses ?? null, sender.domain)
        await sending.updateEmailSenders({ id: sender.id, status, paused_cause: null })
        logger.info(
          `cp.email_sender_resumed ${JSON.stringify({ tenant_id: sender.tenant_id, status })}`
        )
      }
      applied += 1
    }
    return new StepResponse(applied)
  }
)

export const applySesEventsWorkflow = createWorkflow(
  { name: "cp-email-ses-events", store: false },
  (input: WorkflowData<SesEventsInput>) => new WorkflowResponse(applyStep(input))
)
