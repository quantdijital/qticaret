import type { Logger } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import type { EmailDnsRecord } from "@qticaret/types/control-plane"
import { emailRelaySetup } from "../../lib/email-relay/env"
import { provisionSender, teardownSender } from "../../lib/email-relay/provision"
import type { ProvisionedSender, SenderSetup } from "../../lib/email-relay/provision"
import { sesTenantName } from "../../lib/email-relay/ses-api"
import { emailSendingIn, tenantsIn } from "../modules"
import { undoableStep } from "../undoable"

/**
 * A shop's SES sender (adr/0090 §2, docs/27 M1): the shop must exist and
 * have none yet; then SES's tenant, identity, MAIL FROM and associations
 * (`provision.ts`, each undone if a later one fails); then our row with
 * the DNS records. If the row cannot be written, SES's side is torn down.
 */

export interface ProvisionSenderInput {
  tenant_id: string
  domain: string
}

export interface ProvisionSenderResult {
  id: string
  domain: string
  status: "pending_dns"
  records: EmailDnsRecord[]
}

const relayOrFail = () => {
  const setup = emailRelaySetup()
  if (!setup) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "cp.email_relay_off")
  }
  return setup
}

const checkStep = createStep(
  "cp-email-sender-check",
  async (input: ProvisionSenderInput, { container }) => {
    relayOrFail()
    await tenantsIn(container).retrieveTenant(input.tenant_id)
    const sending = emailSendingIn(container)
    const [own] = await sending.listEmailSenders({ tenant_id: input.tenant_id }, { take: 1 })
    const [taken] = await sending.listEmailSenders({ domain: input.domain }, { take: 1 })
    if (own || taken) {
      throw new MedusaError(MedusaError.Types.DUPLICATE_ERROR, "cp.email_sender_exists")
    }
    return new StepResponse<SenderSetup>({
      tenantName: sesTenantName(input.tenant_id),
      domain: input.domain,
    })
  }
)

const sesStep = createStep(
  "cp-email-sender-ses",
  async (setup: SenderSetup, { container }) => {
    const relay = relayOrFail()
    const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
    const sender = await provisionSender(relay.ses, relay.account, setup, (step) => {
      logger.error(`cp.email_sender_undo_failed ${JSON.stringify({ step })}`)
    })
    return new StepResponse<ProvisionedSender, SenderSetup>(sender, setup)
  },
  async (setup, { container }) => {
    const relay = emailRelaySetup()
    if (!setup || !relay) {
      return
    }
    const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
    await teardownSender(relay.ses, relay.account, setup, (step) => {
      logger.error(`cp.email_sender_undo_failed ${JSON.stringify({ step })}`)
    })
  }
)

const saveStep = undoableStep(
  "cp-email-sender-save",
  async (input: { tenant_id: string; sender: ProvisionedSender }, container) => {
    const row = await emailSendingIn(container).createEmailSenders({
      tenant_id: input.tenant_id,
      domain: input.sender.domain,
      ses_tenant_name: input.sender.tenantName,
      status: "pending_dns",
      dns_records: input.sender.records as unknown as Record<string, unknown>,
    })
    const output: ProvisionSenderResult = {
      id: row.id,
      domain: row.domain,
      status: "pending_dns",
      records: input.sender.records,
    }
    return { output, undo: row.id }
  },
  async (id: string, container) => {
    await emailSendingIn(container).deleteEmailSenders(id)
  }
)

export const provisionEmailSenderWorkflow = createWorkflow(
  { name: "cp-email-sender-provision", store: false },
  (input: WorkflowData<ProvisionSenderInput>) => {
    const setup = checkStep(input)
    const sender = sesStep(setup)
    return new WorkflowResponse(saveStep({ tenant_id: input.tenant_id, sender }))
  }
)
