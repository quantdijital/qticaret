import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { errorSummary, logger } from "../../../lib/logging"
import { isStuck, statusNow, undoOpenOf, undoUntilOf } from "../../../lib/ai/chat/actions/block"
import type { ActionRow } from "../../../lib/ai/chat/actions/block"
import { STUCK_MS, UNDO_TTL_MS } from "../../../lib/ai/chat/actions/types"
import type {
  ActionContext,
  ActionOutcome,
  ActionStatus,
  ExecOutcome,
} from "../../../lib/ai/chat/actions/types"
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
  /** The status before the claim: an undo that fails goes back to it. */
  was: ActionStatus
}

/** An undo takes a done action, or a failed one that kept what it wrote. */
const UNDO_FROM: readonly ActionStatus[] = ["done", "failed"]

const conflict = (key: string) => new MedusaError(MedusaError.Types.CONFLICT, key)
export const actionNotFound = () =>
  new MedusaError(MedusaError.Types.NOT_FOUND, "ai.action_not_found")

/** Why a click cannot take an action in this state; null when it can. */
export function refusalOf(
  row: Pick<ActionRow, "status" | "expires_at" | "updated_at" | "undo_until" | "result">,
  op: ActionOp,
  now: Date
): string | null {
  const status = statusNow(row, now)
  if (op === "undo") {
    if (status === "undoing") {
      return "ai.action_in_progress"
    }
    return undoOpenOf(row, now) ? null : "ai.action_undo_unavailable"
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
    const read = await store.actionFor(input.user_id, input.action_id)
    if (read === null) {
      throw actionNotFound()
    }
    const now = new Date()
    // A run cut short is written as failed first (its undo window as the card showed it)
    const row = isStuck(read, now)
      ? ((await store.failStuck(input.user_id, read.id, {
          cutoff: new Date(now.getTime() - STUCK_MS),
          undo_until: undoUntilOf(read, now),
        })) ?? read)
      : read
    // Clicked twice: the first click's outcome, nothing run again
    if (
      (input.op === "confirm" && row.status === "done") ||
      (input.op === "undo" && row.status === "undone")
    ) {
      return new StepResponse<ActionClaimed>({ row, repeat: true, was: row.status })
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
          : { from: UNDO_FROM, to: "undoing" as const, now, undoOpen: true }
    const was = row.status
    const claimed = await store.claimAction(input.user_id, input.action_id, move)
    if (claimed === null) {
      // Another click took it between the read and the claim
      throw conflict("ai.action_in_progress")
    }
    return new StepResponse<ActionClaimed>({ row: claimed, repeat: false, was })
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
    const store = container.resolve<AiChatModuleService>(AI_CHAT_MODULE)
    // What a confirm wrote so far, kept on the row as it goes: a failure mid-way stays undoable
    let saved: Record<string, unknown> | null = null
    const context: ActionContext = {
      container,
      role: input.role,
      locale: row.locale,
      user_id: input.user_id,
      action_id: row.id,
      progress:
        input.op === "undo"
          ? () => store.touchAction(row.id)
          : async (undo) => {
              saved = undo
              await store.saveProgress(row.id, undo)
            },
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
