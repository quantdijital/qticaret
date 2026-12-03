import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { errorSummary, logger } from "../../../lib/logging"
import type { ActionRow } from "../../../lib/ai/chat/actions/block"
import { SCHEDULE_GRACE_MS, UNDO_TTL_MS } from "../../../lib/ai/chat/actions/types"
import type { ActionContext, ActionOutcome, ExecOutcome } from "../../../lib/ai/chat/actions/types"
import type { StaffRole } from "../../../lib/staff/permissions"
import { AI_CHAT_MODULE } from "../../../modules/ai-chat"
import type AiChatModuleService from "../../../modules/ai-chat/service"
import type { ActionBy, ActionClaimed, ActionOp } from "./claim"
import { actionDefOf, mayRun } from "./registry"

/**
 * The run of a claimed action (adr/0093 Ek 2026-12-04, Ek "Planlı
 * eylemler"): its stored payload run (never anything the click sent), or
 * its kept undo. A planned run is asked again at its time, nobody at the
 * screen: its approver's role now, and whether its time is not long gone
 * (the server was down); either failing runs nothing and settles failed.
 */

export { actionClaimStep, actionNotFound, refusalOf } from "./claim"
export type { ActionBy, ActionClaimInput, ActionClaimed, ActionOp } from "./claim"

export interface ActionRunResult {
  outcome: ActionOutcome | null
  undo: Record<string, unknown> | null
  target: NonNullable<ExecOutcome["target"]> | null
  /** A server message key when nothing (or not all) could run. */
  error: string | null
}

const SKIP: ActionRunResult = { outcome: null, undo: null, target: null, error: null }

/** Whether this op runs nothing: a cancel, a planned return taken off, an approval for later. */
export const runsNothing = (op: ActionOp, row: Pick<ActionRow, "status">): boolean =>
  op === "cancel" || op === "cancel_revert" || (op === "confirm" && row.status === "scheduled")

/** A planned time missed by more than the grace (the server was down): not run late. */
export function missedTime(row: Pick<ActionRow, "run_at" | "revert_at">, op: ActionOp, now: Date) {
  const at = op === "revert" ? row.revert_at : op === "run" ? row.run_at : null
  return at !== null && new Date(at).getTime() + SCHEDULE_GRACE_MS < now.getTime()
}

export const actionRunStep = createStep(
  "ai-chat-action-run",
  async (
    input: {
      claimed: ActionClaimed
      op: ActionOp
      by: ActionBy
      user_id: string
      role: StaffRole | null
    },
    { container }
  ) => {
    const { row, repeat } = input.claimed
    if (repeat || runsNothing(input.op, row)) {
      return new StepResponse<ActionRunResult>(SKIP)
    }
    const def = actionDefOf(row.kind)
    if (def === null || input.role === null || !mayRun(input.role, def)) {
      // The approver gone, or their role no longer making this change: the plan runs nothing
      return new StepResponse<ActionRunResult>({
        ...SKIP,
        error: input.by === "scheduler" ? "ai.action_forbidden_at_run" : "ai.action_forbidden",
      })
    }
    if (input.by === "scheduler" && missedTime(row, input.op, new Date())) {
      return new StepResponse<ActionRunResult>({ ...SKIP, error: "ai.action_missed" })
    }
    const store = container.resolve<AiChatModuleService>(AI_CHAT_MODULE)
    const backwards = input.op === "undo" || input.op === "revert"
    // What a run wrote so far, kept on the row as it goes: a failure mid-way stays undoable
    let saved: Record<string, unknown> | null = null
    const context: ActionContext = {
      container,
      role: input.role,
      locale: row.locale,
      // The approver's: each record written names them, as their click would
      user_id: row.user_id,
      action_id: row.id,
      scheduled: input.by === "scheduler",
      progress: backwards
        ? () => store.touchAction(row.id)
        : async (undo) => {
            saved = undo
            await store.saveProgress(row.id, undo)
          },
    }
    try {
      if (backwards) {
        const undo = row.result?.undo ?? null
        if (def.undo === undefined || undo === null) {
          return new StepResponse<ActionRunResult>({ ...SKIP, error: "ai.action_undo_unavailable" })
        }
        const outcome = await def.undo(context, row.payload, undo)
        // Nothing could be taken back (the record moved on): the action stays done, no undo left
        if (outcome.changed === 0 && outcome.failed > 0) {
          return new StepResponse<ActionRunResult>({ ...SKIP, error: "ai.action_undo_unavailable" })
        }
        return new StepResponse<ActionRunResult>({ ...SKIP, outcome })
      }
      const ran = await def.execute(context, row.payload)
      if ("stale" in ran) {
        return new StepResponse<ActionRunResult>({ ...SKIP, error: "ai.action_stale" })
      }
      const { undo, target, ...outcome } = ran
      return new StepResponse<ActionRunResult>({
        outcome,
        undo,
        target: target ?? null,
        error: null,
      })
    } catch (error) {
      logger.warn({
        event: "ai.chat_action_failed",
        kind: row.kind,
        op: input.op,
        err: errorSummary(error),
      })
      return new StepResponse<ActionRunResult>({ ...SKIP, undo: saved, error: "ai.action_failed" })
    }
  }
)

/** How long "Geri al" stays from now, for a kind that offers it and wrote something. */
export const undoUntil = (
  undoable: boolean,
  outcome: ActionOutcome | null,
  now: Date
): Date | null =>
  undoable && outcome !== null && outcome.changed > 0 ? new Date(now.getTime() + UNDO_TTL_MS) : null
