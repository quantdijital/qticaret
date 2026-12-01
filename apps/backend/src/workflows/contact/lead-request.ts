import { emitEventStep } from "@medusajs/medusa/core-flows"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import type { LeadDetails, ReceiveInput } from "../../modules/contact-messages/service"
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

/**
 * Words a lead as a contact message (2026-12-01): who asks, their company
 * and website sealed with the message; the size, platform and service,
 * no person's data, open in `details` for the panel's list.
 */
export function leadMessage(input: LeadRequestInput): ReceiveInput {
  const details: LeadDetails = {
    monthly_orders: input.monthly_orders,
    ...(input.current_platform ? { current_platform: input.current_platform } : {}),
    ...(input.subject === "quote" && input.service ? { service: input.service } : {}),
    consent: true,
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
    product_id: null,
    details,
  }
}

const leadMessageStep = createStep("lead-request-word", (input: LeadRequestInput) => {
  return new StepResponse(leadMessage(input))
})

/**
 * A demo or quote request from a lead form: kept sealed as a contact
 * message, the shop alerted as for any message (its subject only).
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
