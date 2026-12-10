import type { CreateNotificationDTO, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type { ActionRow } from "../../../lib/ai/chat/actions/block"
import { ACTION_TITLES } from "../../../lib/ai/chat/actions/texts"
import { errorSummary, logger } from "../../../lib/logging"
import { notificationText } from "../../../lib/notifications/messages"

/**
 * A planned action's outcome told to its approver alone (adr/0093 Ek
 * "Planlı eylemler"): nobody was at the screen when it ran, so the bell
 * says it ran, failed, was put back (or could not be), will soon run, was
 * cancelled by a manager or cut short. The alert is the approver's
 * (`receiver_id`): the feed shows one's own beside the shop's, never
 * another's. Its data names the action and its conversation, the kind's
 * title and the server's summary of the shop's records; no customer's
 * data. Once per action and event.
 *
 * What the shop must not lose (PR #697 review C1, O1, O3) is told to its
 * owners and admins too (`ai.action_team_*`, no receiver, read by role:
 * `lib/notifications/access.ts`): a return that could not be made, a run
 * cut short, a plan whose approver left.
 */

export type AiActionAlert =
  | "ran"
  | "failed"
  | "reverted"
  | "revert_failed"
  | "reminder"
  | "cancelled"
  | "revert_cancelled"
  | "interrupted"

export type AiTeamAlert = "cancelled" | "reverted" | "revert_failed" | "interrupted"

type Row = Pick<ActionRow, "id" | "user_id" | "conversation_id" | "kind" | "locale" | "preview">

async function write(
  container: Pick<MedusaContainer, "resolve">,
  row: Row,
  notification: Pick<
    CreateNotificationDTO,
    "trigger_type" | "receiver_id" | "idempotency_key" | "data"
  >
): Promise<void> {
  try {
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      resource_type: "ai_chat_action",
      resource_id: row.id,
      ...notification,
    })
  } catch (error) {
    // The outcome stands and the conversation says it: a lost alert is logged, not retried
    logger.error({ event: "ai.action_notify_failed", actionId: row.id, err: errorSummary(error) })
  }
}

export async function notifyApprover(
  container: Pick<MedusaContainer, "resolve">,
  row: Row,
  event: AiActionAlert,
  extra: { error_code?: string | null; run_at?: string | null } = {}
): Promise<void> {
  const title = ACTION_TITLES[row.kind][row.locale]
  await write(container, row, {
    trigger_type: `ai.action_${event}`,
    receiver_id: row.user_id,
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
}

/** The shop's owners and admins told (no receiver; the feed shows it by role). */
export async function notifyTeam(
  container: Pick<MedusaContainer, "resolve">,
  row: Row,
  event: AiTeamAlert,
  extra: { error_code?: string | null } = {}
): Promise<void> {
  const title = ACTION_TITLES[row.kind][row.locale]
  await write(container, row, {
    trigger_type: `ai.action_team_${event}`,
    idempotency_key: `ai.action_team_${event}:${row.id}`,
    data: {
      kind: "ai_action_team",
      event,
      action_id: row.id,
      action_kind: row.kind,
      summary: row.preview.summary,
      ...(extra.error_code ? { error_code: extra.error_code } : {}),
      ...notificationText(`ai.action_team_${event}`, { title, summary: row.preview.summary }),
    },
  })
}

/**
 * Who is told of a settled op: the job's run and return to the approver
 * (to the team too when the return was not wholly made, or its approver
 * is gone); a manager's cancel of another's plan to its approver (D7).
 */
export async function tellOutcome(
  container: Pick<MedusaContainer, "resolve">,
  input: {
    op: string
    by: "person" | "scheduler"
    row: Row & Pick<ActionRow, "status" | "error_code">
    /** What the op made or took back (a return's own counts). */
    undone: { failed: number } | null
    /** The job found no approver any more (removed, or no role). */
    approverGone: boolean
    /** Who clicked. */
    actor: string | null
  }
): Promise<void> {
  const { row } = input
  const error = { error_code: row.error_code }
  const approver = async (event: AiActionAlert) => {
    if (!input.approverGone) {
      await notifyApprover(container, row, event, error)
    }
  }
  if (input.by === "scheduler") {
    if (input.op === "run") {
      await approver(row.status === "done" ? "ran" : "failed")
    } else if (input.op === "revert") {
      const whole = row.status === "undone" && (input.undone?.failed ?? 0) === 0
      // A partial return (a part no longer fit) is told as not made, to both (PR #701 review D4)
      await approver(whole ? "reverted" : "revert_failed")
      if (!whole) {
        await notifyTeam(container, row, "revert_failed", error)
      } else if (input.approverGone) {
        await notifyTeam(container, row, "reverted")
      }
    }
    return
  }
  if (input.actor === null || input.actor === row.user_id) {
    return
  }
  // A manager's click on a plan whose approver left writes nothing to that person (review Y3)
  if (!(await isUser(container, row.user_id))) {
    return
  }
  if (input.op === "cancel" && row.status === "cancelled") {
    await approver("cancelled")
  } else if (input.op === "cancel_revert") {
    await approver("revert_cancelled")
  }
}

/** Whether the person is still a user here; unread counts as gone (nothing is written to them). */
async function isUser(container: Pick<MedusaContainer, "resolve">, userId: string) {
  try {
    const users = await container
      .resolve(Modules.USER)
      .listUsers({ id: userId }, { select: ["id"], take: 1 })
    return users.length > 0
  } catch (error) {
    logger.warn({ event: "ai.action_approver_unread", err: errorSummary(error) })
    return false
  }
}

/**
 * A run or a return cut short that had a planned time: its approver and
 * the team told (review O3). A return cut short is told as a return not
 * made (review Y2): its plan ended with it, so no later return mends it.
 */
export async function tellInterrupted(
  container: Pick<MedusaContainer, "resolve">,
  row: Row & Pick<ActionRow, "error_code">,
  /** The approver still on the team (a removed one is not written to). */
  approverHere: boolean,
  /** What was cut short. */
  was: "run" | "revert"
): Promise<void> {
  const event = was === "revert" ? "revert_failed" : "interrupted"
  if (approverHere) {
    await notifyApprover(container, row, event, { error_code: row.error_code })
  }
  await notifyTeam(container, row, event, { error_code: row.error_code })
}
