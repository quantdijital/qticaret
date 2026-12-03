import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { errorSummary, logger } from "../../../lib/logging"
import { statusNow } from "../../../lib/ai/chat/actions/block"
import type { ActionRow } from "../../../lib/ai/chat/actions/block"
import { UNDO_TTL_MS } from "../../../lib/ai/chat/actions/types"
import type { ActionContext, ActionOutcome, ExecOutcome } from "../../../lib/ai/chat/actions/types"
import type { StaffRole } from "../../../lib/staff/permissions"
import { AI_CHAT_MODULE } from "../../../modules/ai-chat"
import type AiChatModuleService from "../../../modules/ai-chat/service"
import { actionDefOf, mayRun } from "./registry"

/**
 * The steps of an action's click (adr/0093 Ek 2026-12-04): the action
 * taken by one statement (its person's, not past its time, in the state
 * the click needs) after the role is asked again; then the stored payload
 * run (never anything the click sent). A second click on a done action is
 * answered with what it did; nothing runs twice.
 */

export type ActionOp = "confirm" | "cancel" | "undo"

export interface ActionClaimInput {
  user_id: string
  /** The person's role now, as the panel's own guard reads it. */
  role: StaffRole | null
  action_id: string
  op: ActionOp
}

export interface ActionClaimed {
  row: ActionRow
  /** A repeated confirm of a done action, or undo of an undone one: nothing runs. */
  repeat: boolean
}

const conflict = (key: string) => new MedusaError(MedusaError.Types.CONFLICT, key)
export const actionNotFound = () =>
  new MedusaError(MedusaError.Types.NOT_FOUND, "ai.action_not_found")

/** Why a click cannot take an action in this state; null when it can. */
export function refusalOf(
  row: Pick<ActionRow, "status" | "expires_at" | "undo_until">,
  op: ActionOp,
  now: Date
): string | null {
  const status = statusNow(row, now)
  if (op === "undo") {
    if (status === "undoing") {
      return "ai.action_in_progress"
    }
    const open =
      status === "done" &&
      row.undo_until !== null &&
      new Date(row.undo_until).getTime() > now.getTime()
    return open ? null : "ai.action_undo_unavailable"
  }
  if (status === "expired") {
    return "ai.action_expired"
  }
  if (status === "confirmed") {
    return "ai.action_in_progress"
  }
  return status === "proposed" ? null : "ai.action_not_open"
}

export const actionClaimStep = createStep(
  "ai-chat-action-claim",
  async (input: ActionClaimInput, { container }) => {
    const store = container.resolve<AiChatModuleService>(AI_CHAT_MODULE)
    const row = await store.actionFor(input.user_id, input.action_id)
    if (row === null) {
      throw actionNotFound()
    }
    const now = new Date()
    // Clicked twice: the first click's outcome, nothing run again
    if (
      (input.op === "confirm" && row.status === "done") ||
      (input.op === "undo" && row.status === "undone")
    ) {
      return new StepResponse<ActionClaimed>({ row, repeat: true })
    }
    const def = actionDefOf(row.kind)
    // Asked again now: a role taken away since the card was made runs nothing
    if (
      input.op !== "cancel" &&
      (def === null || input.role === null || !mayRun(input.role, def))
    ) {
      throw new MedusaError(MedusaError.Types.FORBIDDEN, "ai.action_forbidden")
    }
    const refusal = refusalOf(row, input.op, now)
    if (refusal !== null) {
      throw conflict(refusal)
    }
    const move =
      input.op === "confirm"
        ? { from: "proposed" as const, to: "confirmed" as const, now, unexpired: true }
        : input.op === "cancel"
          ? { from: "proposed" as const, to: "cancelled" as const, now }
          : { from: "done" as const, to: "undoing" as const, now, undoOpen: true }
    const claimed = await store.claimAction(input.user_id, input.action_id, move)
    if (claimed === null) {
      // Another click took it between the read and the claim
      throw conflict("ai.action_in_progress")
    }
    return new StepResponse<ActionClaimed>({ row: claimed, repeat: false })
  }
)

export interface ActionRunResult {
  outcome: ActionOutcome | null
  undo: Record<string, unknown> | null
  target: NonNullable<ExecOutcome["target"]> | null
  /** A server message key when nothing (or not all) could run. */
  error: string | null
}

const SKIP: ActionRunResult = { outcome: null, undo: null, target: null, error: null }

export const actionRunStep = createStep(
  "ai-chat-action-run",
  async (
    input: { claimed: ActionClaimed; op: ActionOp; user_id: string; role: StaffRole | null },
    { container }
  ) => {
    const { row, repeat } = input.claimed
    if (repeat || input.op === "cancel") {
      return new StepResponse<ActionRunResult>(SKIP)
    }
    const def = actionDefOf(row.kind)
    if (def === null || input.role === null) {
      return new StepResponse<ActionRunResult>({ ...SKIP, error: "ai.action_forbidden" })
    }
    const context: ActionContext = {
      container,
      role: input.role,
      locale: row.locale,
      user_id: input.user_id,
      action_id: row.id,
    }
    try {
      if (input.op === "undo") {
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
      return new StepResponse<ActionRunResult>({ ...SKIP, error: "ai.action_failed" })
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
