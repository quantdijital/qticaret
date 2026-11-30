import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import type { AddMessageInput, OpenRequestInput } from "../../modules/support-desk/service"
import type { Side, SupportRequestRow } from "../../modules/support-desk/sql"
import { supportDeskIn } from "../modules"
import { undoableStep } from "../undoable"

/**
 * The support desk's changes (adr/0061 Ek "Destek talepleri"), each one
 * locked transaction in the module, undone if a later step ever fails: a
 * new request dropped, a message taken back, the request's fields put back.
 */

const openStep = undoableStep(
  "cp-support-open",
  async (input: OpenRequestInput, container) => {
    const request = await supportDeskIn(container).openRequest(input)
    return { output: request, undo: request.id }
  },
  async (id: string, container) => {
    await supportDeskIn(container).dropRequest(id)
  }
)

/** A shop's new request with its first message; its limits held by the module. */
export const openSupportRequestWorkflow = createWorkflow(
  { name: "cp-support-open", store: false },
  (input: WorkflowData<OpenRequestInput>) => new WorkflowResponse(openStep(input))
)

interface Undo {
  before: SupportRequestRow
  messageId: string | null
}

const restore = async (undo: Undo, container: Parameters<typeof supportDeskIn>[0]) => {
  await supportDeskIn(container).restore(undo.before, undo.messageId)
}

const messageStep = undoableStep(
  "cp-support-message",
  async (input: AddMessageInput, container) => {
    const { request, before, messageId } = await supportDeskIn(container).addMessage(input)
    return { output: request, undo: { before, messageId } }
  },
  restore
)

/** The shop's answer, a staff reply or a staff note. */
export const postSupportMessageWorkflow = createWorkflow(
  { name: "cp-support-message", store: false },
  (input: WorkflowData<AddMessageInput>) => new WorkflowResponse(messageStep(input))
)

export interface SupportStatusInput {
  requestId: string
  tenantId: string | null
  action: "close" | "reopen"
  now: Date
}

const statusStep = undoableStep(
  "cp-support-status",
  async (input: SupportStatusInput, container) => {
    const { request, before } = await supportDeskIn(container).setStatus(input)
    return { output: request, undo: { before, messageId: null } }
  },
  restore
)

/** Closed or opened again, by the shop (its own) or staff. */
export const setSupportStatusWorkflow = createWorkflow(
  { name: "cp-support-status", store: false },
  (input: WorkflowData<SupportStatusInput>) => new WorkflowResponse(statusStep(input))
)

export interface SupportAssignInput {
  requestId: string
  assigneeId: string | null
  now: Date
}

const assignStep = undoableStep(
  "cp-support-assign",
  async (input: SupportAssignInput, container) => {
    const { request, before } = await supportDeskIn(container).assign(input)
    return { output: request, undo: { before, messageId: null } }
  },
  restore
)

/** Who on the staff looks after a request. */
export const assignSupportRequestWorkflow = createWorkflow(
  { name: "cp-support-assign", store: false },
  (input: WorkflowData<SupportAssignInput>) => new WorkflowResponse(assignStep(input))
)

export interface SupportReadInput {
  requestId: string
  tenantId: string | null
  side: Side
  now: Date
}

const readStep = undoableStep(
  "cp-support-read",
  async (input: SupportReadInput, container) => {
    const before = await supportDeskIn(container).markRead({ ...input, now: input.now })
    return { output: before, undo: null }
  },
  // A read mark is no change worth taking back
  () => Promise.resolve()
)

/** A side has read the request up to now. */
export const markSupportReadWorkflow = createWorkflow(
  { name: "cp-support-read", store: false },
  (input: WorkflowData<SupportReadInput>) => new WorkflowResponse(readStep(input))
)
