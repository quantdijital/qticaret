import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type { ActionRow } from "../../../lib/ai/chat/actions/block"
import { ACTION_TITLES } from "../../../lib/ai/chat/actions/texts"
import { errorSummary, logger } from "../../../lib/logging"
import { notificationText } from "../../../lib/notifications/messages"

/**
 * A planned action's outcome told to its approver alone (adr/0093 Ek
 * "Planlı eylemler"): nobody was at the screen when it ran, so the bell
 * says it ran, failed, was put back (or could not be), or will soon run.
 * The alert is the approver's (`receiver_id`): the feed shows one's own
 * beside the shop's, never another's. Its data names the action and its
 * conversation, the kind's title and the server's summary of the shop's
 * records; no customer's data. Once per action and event.
 */

export type AiActionAlert = "ran" | "failed" | "reverted" | "revert_failed" | "reminder"

export async function notifyApprover(
  container: Pick<MedusaContainer, "resolve">,
  row: Pick<ActionRow, "id" | "user_id" | "conversation_id" | "kind" | "locale" | "preview">,
  event: AiActionAlert,
  extra: { error_code?: string | null; run_at?: string | null } = {}
): Promise<void> {
  const title = ACTION_TITLES[row.kind][row.locale]
  try {
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      trigger_type: `ai.action_${event}`,
      receiver_id: row.user_id,
      resource_type: "ai_chat_action",
      resource_id: row.id,
      idempotency_key: `ai.action_${event}:${row.id}`,
      data: {
        kind: "ai_action",
        event,
        action_id: row.id,
        conversation_id: row.conversation_id,
        action_kind: row.kind,
        summary: row.preview.summary,
        ...(extra.error_code ? { error_code: extra.error_code } : {}),
        ...(extra.run_at ? { run_at: extra.run_at } : {}),
        ...notificationText(`ai.action_${event}`, { title, summary: row.preview.summary }),
      },
    })
  } catch (error) {
    // The outcome stands and the conversation says it: a lost alert is logged, not retried
    logger.error({ event: "ai.action_notify_failed", actionId: row.id, err: errorSummary(error) })
  }
}
