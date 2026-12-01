import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import {
  openSupportStep,
  postSupportStep,
  supportReadStep,
  supportStatusStep,
} from "./steps/support-desk"
import type { OpenSupportInput, PostSupportInput, SupportStatusInput } from "./steps/support-desk"
import { uploadSupportAttachmentStep } from "./steps/support-attachments"

/**
 * "Yeni talep": a support request opened on the control plane (adr/0061 Ek
 * "Destek talepleri"). None of these keeps a run record (`store: false`,
 * review I3): their inputs and outputs carry the owner's words.
 */
export const openSupportRequestWorkflow = createWorkflow(
  { name: "support-desk-open", store: false },
  (input: OpenSupportInput) => new WorkflowResponse(openSupportStep(input))
)

/** The shop's answer on one of its requests. */
export const postSupportMessageWorkflow = createWorkflow(
  { name: "support-desk-message", store: false },
  (input: PostSupportInput) => new WorkflowResponse(postSupportStep(input))
)

/** A request closed or opened again by the shop. */
export const setSupportStatusWorkflow = createWorkflow(
  { name: "support-desk-status", store: false },
  (input: SupportStatusInput) => new WorkflowResponse(supportStatusStep(input))
)

/** The platform's answers on a request read. */
export const markSupportReadWorkflow = createWorkflow(
  { name: "support-desk-read", store: false },
  (input: { request_id: string }) => new WorkflowResponse(supportReadStep(input))
)

/** An image for the shop's next message, kept pending by the control plane (its bytes, base64). */
export const uploadSupportAttachmentWorkflow = createWorkflow(
  { name: "support-desk-upload", store: false },
  (input: { content: string }) => new WorkflowResponse(uploadSupportAttachmentStep(input))
)
