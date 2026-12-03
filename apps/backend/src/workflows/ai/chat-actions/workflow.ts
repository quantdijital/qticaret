import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { PANEL_SCREENS } from "../../../lib/ai/assistant/screens"
import type { AssistantLocale } from "../../../lib/ai/assistant/tools/types"
import type { ActionRow } from "../../../lib/ai/chat/actions/block"
import { ACTION_TITLES } from "../../../lib/ai/chat/actions/texts"
import { UNDO_TTL_MS } from "../../../lib/ai/chat/actions/types"
import type { Block } from "../../../lib/ai/chat/blocks"
import { serverErrorMessage } from "../../../lib/errors/messages"
import { errorSummary, logger } from "../../../lib/logging"
import type { StaffRole } from "../../../lib/staff/permissions"
import { AI_CHAT_MODULE } from "../../../modules/ai-chat"
import type AiChatModuleService from "../../../modules/ai-chat/service"
import type { ActionSettle } from "../../../modules/ai-chat/actions-store"
import { AUDIT_LOG_MODULE } from "../../../modules/audit-log"
import type AuditLogModuleService from "../../../modules/audit-log/service"
import type { AuditWho } from "../steps/chat-save"
import { actionDefOf } from "./registry"
import { actionClaimStep, actionRunStep, undoUntil } from "./steps"
import type { ActionClaimed, ActionOp, ActionRunResult } from "./steps"

/**
 * An action's click (adr/0093 Ek 2026-12-04): confirm, cancel or undo.
 * Claimed, run on its stored payload, settled: its row, a reply in the
 * conversation that says what was done, and an audit entry marked as the
 * assistant's with the action's id (each product written has its own).
 * No model is called and nothing is charged.
 */

export interface ChatActionInput {
  user_id: string
  role: StaffRole | null
  action_id: string
  op: ActionOp
  audit: AuditWho
  /** The route, as the audit entry names it. */
  route: string
}

export interface ChatActionOutput {
  row: ActionRow
  /** The reply written into the conversation; null when none was (a repeat, a cancel). */
  message: { id: string; role: "assistant"; blocks: Block[]; created_at: string } | null
  /** The server message key the route answers with when the click ran nothing. */
  error: string | null
}

const FAILED: Readonly<Record<AssistantLocale, string>> = {
  tr: "İşlem uygulanamadı: {reason}",
  en: "The change was not made: {reason}",
}

const PARTLY: Readonly<Record<AssistantLocale, string>> = {
  tr: " {n} kayıt uygulanamadı ya da o arada değiştiği için atlandı.",
  en: " {n} records failed or were left as they changed meanwhile.",
}

const HALFWAY: Readonly<Record<AssistantLocale, string>> = {
  tr: " Yazılan kayıtlar Geri al ile geri alınabilir.",
  en: " What was written can be taken back with Undo.",
}

/** An undo's data as the audit entry names it: ids kept, lists counted. */
export const undoSummaryOf = (undo: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(undo).map(([key, value]) => [
      key,
      Array.isArray(value) ? { count: value.length } : value,
    ])
  )

function settleOf(
  input: { claimed: ActionClaimed; ran: ActionRunResult; op: ActionOp },
  now: Date
): ActionSettle | null {
  const { claimed, ran, op } = input
  const row = claimed.row
  if (claimed.repeat || op === "cancel") {
    return null
  }
  const undoable = actionDefOf(row.kind)?.undoable ?? false
  if (op === "undo") {
    // Not taken back: the action is as it was (done, or failed mid-way), with no undo left
    return ran.outcome === null
      ? { status: claimed.was, error_code: ran.error, undo_until: null, result: row.result }
      : {
          status: "undone",
          result: { ...row.result, undo_outcome: ran.outcome },
          undo_until: null,
          error_code: null,
        }
  }
  if (ran.outcome === null) {
    // Failed mid-way: what it wrote stays undoable for the usual window
    const partial = undoable && ran.undo !== null
    return {
      status: "failed",
      error_code: ran.error ?? "ai.action_failed",
      undo_until: partial ? new Date(now.getTime() + UNDO_TTL_MS) : null,
      ...(partial ? { result: { undo: ran.undo } } : {}),
    }
  }
  return {
    status: "done",
    error_code: null,
    result: {
      outcome: ran.outcome,
      undo: ran.undo,
      ...(ran.target === null ? {} : { target: ran.target }),
    },
    undo_until: undoUntil(undoable, ran.outcome, now),
  }
}

function replyOf(
  row: ActionRow,
  ran: ActionRunResult
): { blocks: Block[]; model_context: { text: string } } | null {
  const locale = row.locale
  const outcome = ran.outcome
  // A stale card is answered by the route alone: nothing was done, the card says why
  if (outcome === null && ran.error === "ai.action_stale") {
    return null
  }
  const text =
    outcome === null
      ? FAILED[locale].replace(
          "{reason}",
          serverErrorMessage(ran.error ?? "ai.action_failed", locale)
        ) + (row.status === "failed" && row.undo_until !== null ? HALFWAY[locale] : "")
      : outcome.text +
        (outcome.failed > 0 ? PARTLY[locale].replace("{n}", String(outcome.failed)) : "")
  const screen = PANEL_SCREENS.find((each) => each.key === row.preview.screen)
  const blocks: Block[] = [
    { type: "text", text },
    ...(screen === undefined || outcome === null
      ? []
      : [{ type: "screens" as const, screens: [{ key: screen.key, label: screen.label }] }]),
  ]
  return { blocks, model_context: { text: `[${ACTION_TITLES[row.kind].en}: ${text}]` } }
}

export const actionSettleStep = createStep(
  "ai-chat-action-settle",
  async (
    input: {
      claimed: ActionClaimed
      ran: ActionRunResult
      op: ActionOp
      user_id: string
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
    if (settle !== null) {
      const reply = replyOf(row, input.ran)
      const kept =
        reply === null ? null : await store.appendReply(input.user_id, row.conversation_id, reply)
      if (kept !== null && reply !== null) {
        message = {
          id: kept.id,
          role: "assistant",
          blocks: reply.blocks,
          created_at: kept.created_at.toISOString(),
        }
      }
    }
    if (!input.claimed.repeat) {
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
            op: input.op,
            status: row.status,
            payload: row.payload,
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
      error: input.claimed.repeat ? null : input.ran.error,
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
    }))
  )
  const ran = actionRunStep(
    transform({ input, claimed }, ({ input, claimed }) => ({
      claimed,
      op: input.op,
      user_id: input.user_id,
      role: input.role,
    }))
  )
  const settled = actionSettleStep(
    transform({ input, claimed, ran }, ({ input, claimed, ran }) => ({
      claimed,
      ran,
      op: input.op,
      user_id: input.user_id,
      audit: input.audit,
      route: input.route,
    }))
  )
  return new WorkflowResponse(settled)
})
