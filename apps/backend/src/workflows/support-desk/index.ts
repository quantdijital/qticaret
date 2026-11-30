import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import {
  openSupportStep,
  postSupportStep,
  supportReadStep,
  supportStatusStep,
} from "./steps/support-desk"
import type { OpenSupportInput, PostSupportInput, SupportStatusInput } from "./steps/support-desk"

/** "Yeni talep": a support request opened on the control plane (adr/0061 Ek "Destek talepleri"). */
export const openSupportRequestWorkflow = createWorkflow(
  "support-desk-open",
  (input: OpenSupportInput) => new WorkflowResponse(openSupportStep(input))
)

/** The shop's answer on one of its requests. */
export const postSupportMessageWorkflow = createWorkflow(
  "support-desk-message",
  (input: PostSupportInput) => new WorkflowResponse(postSupportStep(input))
)

/** A request closed or opened again by the shop. */
export const setSupportStatusWorkflow = createWorkflow(
  "support-desk-status",
  (input: SupportStatusInput) => new WorkflowResponse(supportStatusStep(input))
)

/** The platform's answers on a request read. */
export const markSupportReadWorkflow = createWorkflow(
  "support-desk-read",
  (input: { request_id: string }) => new WorkflowResponse(supportReadStep(input))
)
