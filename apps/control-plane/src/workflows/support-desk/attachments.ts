import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import { cleanSupportImage } from "../../lib/support-desk/images"
import type { AttachmentRow } from "../../modules/support-desk/attachments"
import type { Side } from "../../modules/support-desk/sql"
import { supportDeskIn } from "../modules"
import { undoableStep } from "../undoable"

export interface SupportUploadInput {
  /** The request's shop (the signer's for a shop's upload). */
  tenantId: string
  /** The request a staff member uploads on; null for a shop's. */
  requestId: string | null
  side: Side
  /** The staff member's user id; the shop's own id for a shop's upload. */
  uploaderId: string
  /** The file as sent, base64 (a workflow's input is serialized). */
  content: string
  now: Date
}

const uploadStep = undoableStep(
  "cp-support-upload",
  async (input: SupportUploadInput, container) => {
    const clean = await cleanSupportImage(Buffer.from(input.content, "base64"))
    const row = await supportDeskIn(container).addPendingAttachment({
      tenantId: input.tenantId,
      requestId: input.requestId,
      side: input.side,
      uploaderId: input.uploaderId,
      mimeType: clean.mimeType,
      width: clean.width,
      height: clean.height,
      data: clean.data,
      now: input.now,
    })
    return { output: row, undo: row.id }
  },
  async (id: string, container) => {
    await supportDeskIn(container).dropPendingAttachment(id)
  }
)

/**
 * An image for a support message (adr/0061 Ek "Destek talepleri",
 * 2026-12-01): checked by its bytes, re-encoded without its metadata and
 * kept as its uploader's pending one, until the message that carries it is
 * sent. No run record: its input is the file.
 */
export const uploadSupportAttachmentWorkflow = createWorkflow(
  { name: "cp-support-upload", store: false },
  (input: WorkflowData<SupportUploadInput>) =>
    new WorkflowResponse<AttachmentRow>(uploadStep(input))
)
