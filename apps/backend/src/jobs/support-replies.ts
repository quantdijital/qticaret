import type { MedusaContainer } from "@medusajs/framework/types"
import { controlPlaneConfig } from "../lib/control-plane/config"
import { errorSummary, logger } from "../lib/logging"
import { noticeSupportReplies } from "../workflows/support-desk/replies"

/**
 * The platform's answers on the shop's support requests, checked every
 * five minutes (adr/0061 Ek "Destek talepleri"): a new one rings the bell
 * and mails the owners. Unmanaged, it does nothing.
 */
export default async function supportRepliesJob(container: MedusaContainer): Promise<void> {
  if (!controlPlaneConfig().managed) {
    return
  }
  try {
    await noticeSupportReplies(container)
  } catch (error) {
    logger.error({ event: "support_desk.reply_check_failed", err: errorSummary(error) })
  }
}

export const config = {
  name: "support-replies",
  schedule: "*/5 * * * *",
}
