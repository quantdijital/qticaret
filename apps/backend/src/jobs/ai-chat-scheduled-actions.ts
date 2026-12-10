import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../lib/logging"
import { runDueActions } from "../workflows/ai/chat-actions/scheduler"
import { isLockBusy } from "../workflows/pricing/price-history"

/**
 * The chat's planned actions (adr/0093 Ek "Planlı eylemler"): each minute,
 * those whose time came run and planned returns are put back, one run at
 * a time across processes (as the planned publish, S2); each action is
 * also taken by one conditional statement, so none runs twice.
 */
export default async function aiChatScheduledActions(container: MedusaContainer) {
  try {
    const result = await container
      .resolve(Modules.LOCKING)
      .execute("ai-chat-scheduled-actions", () => runDueActions(container), { timeout: 1 })
    if (result.ran.length + result.reverted.length + result.reminded.length > 0) {
      logger.info({
        event: "ai.scheduled_actions_ran",
        ran: result.ran.length,
        reverted: result.reverted.length,
        reminded: result.reminded.length,
        skipped: result.skipped.length,
      })
    }
  } catch (error) {
    if (isLockBusy(error)) {
      return
    }
    logger.error({ event: "ai.scheduled_actions_failed", err: errorSummary(error) })
  }
}

export const config = {
  name: "ai-chat-scheduled-actions",
  schedule: "* * * * *",
}
