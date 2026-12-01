import type { MedusaContainer } from "@medusajs/framework/types"
import { emitEventStep } from "@medusajs/medusa/core-flows"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { ValidationError } from "../../lib/errors"
import type { LeadDetails, ReceiveInput } from "../../modules/contact-messages/service"
import { LEGAL_MODULE } from "../../modules/legal"
import type LegalModuleService from "../../modules/legal/service"
import { leadRefusal, publishedLeadForms } from "./lead-forms"
import { CONTACT_MESSAGE_RECEIVED, receiveContactMessageStep } from "./messages"

/** A lead form's message as the route checked it (subjects `demo`, `quote`). */
export interface LeadRequestInput {
  subject: "demo" | "quote"
  customer_id: string | null
  name: string
  email: string
  phone: string | null
  company: string
  website: string | null
  monthly_orders: LeadDetails["monthly_orders"]
  current_platform?: LeadDetails["current_platform"] | undefined
  service: string | null
  body: string
  consent: true
}

/** The privacy notice the form linked when the lead ticked its box (security review 2026-12-01, B1). */
export interface LeadConsent {
  /** The privacy notice's published version then; null: the shop had published none. */
  privacy_version: number | null
  /** When the box was ticked (the request received), ISO. */
  consented_at: string
}

/**
 * Words a lead as a contact message (2026-12-01): who asks, their company,
 * website and the service priced sealed with the message (security review
 * 2026-12-01, D1); the size and platform, no person's data, open in
 * `details` for the panel's list, with the consent and the notice's version.
 */
export function leadMessage(input: LeadRequestInput, consent: LeadConsent): ReceiveInput {
  const details: LeadDetails = {
    monthly_orders: input.monthly_orders,
    ...(input.current_platform ? { current_platform: input.current_platform } : {}),
    consent: true,
    privacy_version: consent.privacy_version,
    consented_at: consent.consented_at,
  }
  return {
    subject: input.subject,
    order_number: null,
    customer_id: input.customer_id,
    name: input.name,
    email: input.email,
    phone: input.phone,
    body: input.body,
    company: input.company,
    website: input.website,
    ...(input.subject === "quote" && input.service ? { service: input.service } : {}),
    product_id: null,
    details,
  }
}

/**
 * Checks the lead against the published design (security review
 * 2026-12-01, D2): a form of its subject shows, and a quote's service is
 * one its forms offer. Throws a 400 otherwise.
 */
export async function checkLead(
  container: MedusaContainer,
  input: Pick<LeadRequestInput, "subject" | "service">
): Promise<void> {
  const refusal = leadRefusal(await publishedLeadForms(container), input.subject, input.service)
  if (refusal) {
    throw new ValidationError(refusal, {
      field: refusal.endsWith("service_unknown") ? "service" : "subject",
    })
  }
}

const leadMessageStep = createStep(
  "lead-request-word",
  async (input: LeadRequestInput, { container }) => {
    await checkLead(container, input)
    const notice = await container
      .resolve<LegalModuleService>(LEGAL_MODULE)
      .versionOf("privacy_notice", "published")
    return new StepResponse(
      leadMessage(input, {
        privacy_version: notice?.version ?? null,
        consented_at: new Date().toISOString(),
      })
    )
  }
)

/**
 * A demo or quote request from a lead form: checked against the published
 * design, kept sealed as a contact message, the shop alerted as for any
 * message (its subject only).
 */
export const receiveLeadRequestWorkflow = createWorkflow(
  "lead-request-receive",
  (input: LeadRequestInput) => {
    const message = leadMessageStep(input)
    const created = receiveContactMessageStep(message)
    emitEventStep({
      eventName: CONTACT_MESSAGE_RECEIVED,
      data: transform({ created }, ({ created }) => ({ id: created.id })),
    })
    return new WorkflowResponse(created)
  }
)
