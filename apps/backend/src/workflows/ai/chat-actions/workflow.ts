import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import type { ActionRow } from "../../../lib/ai/chat/actions/block"
import type { Block } from "../../../lib/ai/chat/blocks"
import { errorSummary, logger } from "../../../lib/logging"
import type { StaffRole } from "../../../lib/staff/permissions"
import { AI_CHAT_MODULE } from "../../../modules/ai-chat"
import type AiChatModuleService from "../../../modules/ai-chat/service"
import { AUDIT_LOG_MODULE } from "../../../modules/audit-log"
import type AuditLogModuleService from "../../../modules/audit-log/service"
import type { AuditWho } from "../steps/chat-save"
import { notifyApprover } from "./notify"
import type { AiActionAlert } from "./notify"
import { replyOf, settleOf } from "./settle"
import { actionClaimStep, actionRunStep, runsNothing } from "./steps"
import type { ActionBy, ActionClaimed, ActionOp, ActionRunResult } from "./steps"

/**
 * An action's click (adr/0093 Ek 2026-12-04): confirm, cancel or undo;
 * and a planned action's time (Ek "Planlı eylemler"): run or put back by
 * the minute job, or run now, or its plan taken off. Claimed, run on its
 * stored payload, settled: its row, a reply in the conversation that says
 * what was done, an audit entry marked as the assistant's with the
 * action's id (each product written has its own), and for the job's runs
 * an alert to the approver. No model is called and nothing is charged.
 */

export interface ChatActionInput {
  user_id: string
  role: StaffRole | null
  action_id: string
  op: ActionOp
  audit: AuditWho
  /** The route, as the audit entry names it (the job's own name for its runs). */
  route: string
  /** Absent: a person's click. */
  by?: ActionBy
  /** An owner or admin reaching another's planned action from the list (cancel only). */
  manager?: boolean
}

export interface ChatActionOutput {
  row: ActionRow
  /** The reply written into the conversation; null when none was (a repeat, a cancel). */
  message: { id: string; role: "assistant"; blocks: Block[]; created_at: string } | null
  /** The server message key the route answers with when the click ran nothing. */
  error: string | null
}

/** An undo's data as the audit entry names it: ids kept, lists counted. */
export const undoSummaryOf = (undo: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(undo).map(([key, value]) => [
      key,
      Array.isArray(value) ? { count: value.length } : value,
    ])
  )

/** What the audit entry calls the op: an approval for later is a plan made. */
const auditOp = (op: ActionOp, row: ActionRow): string =>
  op === "confirm" && row.status === "scheduled" ? "schedule" : op

/** The approver's alert for a run the job made; null when it says nothing new. */
function alertOf(op: ActionOp, row: ActionRow): AiActionAlert | null {
  if (op === "revert") {
    return row.status === "undone" ? "reverted" : "revert_failed"
  }
  if (op === "run") {
    return row.status === "done" ? "ran" : "failed"
  }
  return null
}

export const actionSettleStep = createStep(
  "ai-chat-action-settle",
  async (
    input: {
      claimed: ActionClaimed
      ran: ActionRunResult
      op: ActionOp
      by: ActionBy
      audit: AuditWho
      route: string
    },
    { container }
  ) => {
    const store = container.resolve<AiChatModuleService>(AI_CHAT_MODULE)
    const now = new Date()
    const settle = settleOf(input, now)
    const row =
      settle === null
        ? input.claimed.row
        : ((await store.settleAction(input.claimed.row.id, settle)) ?? input.claimed.row)
    let message: ChatActionOutput["message"] = null
    if (!input.claimed.repeat) {
      const reply = replyOf(row, input.ran, input.op, input.by, now)
      // The conversation is the approver's: the reply goes there whoever clicked
      const kept =
        reply === null ? null : await store.appendReply(row.user_id, row.conversation_id, reply)
      if (kept !== null && reply !== null) {
        message = {
          id: kept.id,
          role: "assistant",
          blocks: reply.blocks,
          created_at: kept.created_at.toISOString(),
        }
      }
      const alert = input.by === "scheduler" ? alertOf(input.op, row) : null
      if (alert !== null) {
        await notifyApprover(container, row, alert, { error_code: row.error_code })
      }
      try {
        await container.resolve<AuditLogModuleService>(AUDIT_LOG_MODULE).record({
          ...input.audit,
          kind: "mutation",
          action: input.route,
          resource_type: "ai_chat_action",
          resource_id: row.id,
          changes: {
            via: "assistant",
            action_id: row.id,
            kind: row.kind,
            op: auditOp(input.op, row),
            status: row.status,
            payload: row.payload,
            // A planned action: its times, and the job's runs marked as the system's
            ...(row.run_at === null ? {} : { run_at: new Date(row.run_at).toISOString() }),
            ...(row.revert_at === null ? {} : { revert_at: new Date(row.revert_at).toISOString() }),
            ...(input.by === "scheduler" ? { executed_by: "scheduler" } : {}),
            ...(input.ran.outcome === null
              ? {}
              : { changed: input.ran.outcome.changed, failed: input.ran.outcome.failed }),
            ...(input.ran.error === null ? {} : { error: input.ran.error }),
            // The record made (a draft code, a draft text) and what an undo would take back
            ...(input.ran.target === null ? {} : { target: input.ran.target }),
            ...(input.ran.undo === null ? {} : { undo: undoSummaryOf(input.ran.undo) }),
          },
        })
      } catch (error) {
        logger.error({ event: "audit.write_failed", actionId: row.id, err: errorSummary(error) })
      }
    }
    return new StepResponse<ChatActionOutput>({
      row,
      message,
      error: input.claimed.repeat || runsNothing(input.op, row) ? null : input.ran.error,
    })
  }
)

export const chatActionWorkflow = createWorkflow("ai-chat-action", (input: ChatActionInput) => {
  const claimed = actionClaimStep(
    transform({ input }, ({ input }) => ({
      user_id: input.user_id,
      role: input.role,
      action_id: input.action_id,
      op: input.op,
      by: input.by ?? ("person" as const),
      manager: input.manager ?? false,
    }))
  )
  const ran = actionRunStep(
    transform({ input, claimed }, ({ input, claimed }) => ({
      claimed,
      op: input.op,
      by: input.by ?? ("person" as const),
      user_id: input.user_id,
      role: input.role,
    }))
  )
  const settled = actionSettleStep(
    transform({ input, claimed, ran }, ({ input, claimed, ran }) => ({
      claimed,
      ran,
      op: input.op,
      by: input.by ?? ("person" as const),
      audit: input.audit,
      route: input.route,
    }))
  )
  return new WorkflowResponse(settled)
})
