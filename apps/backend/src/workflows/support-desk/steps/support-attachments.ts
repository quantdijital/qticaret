import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import type { SupportAttachment } from "@qticaret/types/control-plane"
import { uploadSupportAttachment } from "../../../lib/control-plane/support-attachments"
import { unwrap } from "../../../lib/support-desk/shop"

/**
 * An image for the shop's next support message (adr/0061 Ek "Destek
 * talepleri", 2026-12-01), already checked by its bytes by the route, sent
 * to the control plane, which checks it again, re-encodes it and keeps it
 * pending. The workflow's only step: nothing after it can fail, and a
 * pending image never sent is dropped by the control plane after a day.
 */
export const uploadSupportAttachmentStep = createStep(
  "support-desk-upload",
  async (input: { content: string }) => {
    const { attachment } = unwrap(
      await uploadSupportAttachment(Buffer.from(input.content, "base64"))
    )
    return new StepResponse<SupportAttachment>(attachment)
  },
  () => Promise.resolve()
)
