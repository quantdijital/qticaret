import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import {
  isStuck,
  revertPending,
  secondConfirmOf,
  statusNow,
  undoOpenOf,
  undoUntilOf,
} from "../../../lib/ai/chat/actions/block"
import type { ActionRow } from "../../../lib/ai/chat/actions/block"
import { STUCK_MS } from "../../../lib/ai/chat/actions/types"
import { ConflictError } from "../../../lib/errors"
import type { ActionStatus } from "../../../lib/ai/chat/actions/types"
import { isSupportActor } from "../../../lib/support-access/session"
import type { StaffRole } from "../../../lib/staff/permissions"
import { AI_CHAT_MODULE } from "../../../modules/ai-chat"
import type AiChatModuleService from "../../../modules/ai-chat/service"
import { actionDefOf, mayRun } from "./registry"

/**
 * The claim of an action's click or of its planned time (adr/0093 Ek
 * 2026-12-04, Ek "Planlı eylemler"): the action read for its person (or,
 * for the minute job and a manager's cancel, by its id), the role asked
 * again, then taken by one conditional statement in the state the op
 * needs, so two clicks, or a click and the job, never both take it.
 */

/**
 * `run`: a planned action run now (its time came, or "Şimdi uygula");
 * `revert`: its planned return; `cancel_revert`: that return taken off.
 */
export type ActionOp = "confirm" | "cancel" | "undo" | "run" | "revert" | "cancel_revert"

/** Who asked: the person at the screen, or the minute job on the approver's behalf. */
export type ActionBy = "person" | "scheduler"

export interface ActionClaimInput {
  user_id: string
  /** The person's role now (the job reads the approver's at run time). */
  role: StaffRole | null
  action_id: string
  op: ActionOp
  by: ActionBy
  /** An owner or admin cancelling another's planned action from the list. */
  manager: boolean
  /** The person answered the card's second question; absent: they did not. */
  confirm_twice?: boolean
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

// Not a MedusaError: its CONFLICT answer replaces the message with a fixed "retry" line, and
// the panel reads the key (`ai.action_stale`, `ai.action_in_progress`…) to say what happened
const conflict = (key: string) => new ConflictError(key)
export const actionNotFound = () =>
  new MedusaError(MedusaError.Types.NOT_FOUND, "ai.action_not_found")

/** A planned time that has passed by the click (or is too near to keep): prepared again. */
const passed = (at: Date | string | null, now: Date): boolean =>
  at !== null && new Date(at).getTime() <= now.getTime()

/** Why a click cannot take an action in this state; null when it can. */
export function refusalOf(
  row: Pick<
    ActionRow,
    "status" | "expires_at" | "updated_at" | "undo_until" | "result" | "run_at" | "revert_at"
  >,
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
  if (op === "run") {
    return status === "scheduled" ? null : "ai.action_not_open"
  }
  if (op === "revert" || op === "cancel_revert") {
    return revertPending(row, status) ? null : "ai.action_not_open"
  }
  if (op === "cancel" && status === "scheduled") {
    return null
  }
  if (status === "expired") {
    return "ai.action_expired"
  }
  if (status === "confirmed") {
    return "ai.action_in_progress"
  }
  if (status !== "proposed") {
    return "ai.action_not_open"
  }
  // A planned time already gone by the click: the card is prepared again, never run late
  return op === "confirm" && (passed(row.run_at, now) || passed(row.revert_at, now))
    ? "ai.action_schedule_passed"
    : null
}

export const SECOND_CONFIRM_REQUIRED = "ai.action_second_confirm_required"

/**
 * A card that asks a second time (a wide change, a link off the shop: its
 * `second_confirm`) runs on a person's click only with that answer given
 * (PR #701 follow-up): the panel asking is not enough, the route asks too.
 * Approve and "Şimdi uygula" need it; the minute job does not ask again,
 * the answer was given when it was planned.
 */
export const needsSecondConfirm = (
  row: Pick<ActionRow, "preview" | "locale">,
  input: Pick<ActionClaimInput, "op" | "by" | "confirm_twice">
): boolean =>
  input.by === "person" &&
  (input.op === "confirm" || input.op === "run") &&
  input.confirm_twice !== true &&
  secondConfirmOf(row.preview, row.locale) !== null

/** The row the op reaches: the person's own; by its id for the job and a manager's cancel. */
async function readFor(store: AiChatModuleService, input: ActionClaimInput) {
  const byId =
    input.by === "scheduler" ||
    (input.manager && (input.op === "cancel" || input.op === "cancel_revert"))
  const row = byId
    ? await store.actionById(input.action_id)
    : await store.actionFor(input.user_id, input.action_id)
  // The job runs only the approver's own (it passes them); a manager reaches a planned one only
  if (row === null || (input.by === "scheduler" && row.user_id !== input.user_id)) {
    return null
  }
  if (byId && input.by === "person" && row.user_id !== input.user_id) {
    const status = statusNow(row, new Date())
    const planned = status === "scheduled" || revertPending(row, status)
    return planned ? row : null
  }
  return row
}

async function take(
  store: AiChatModuleService,
  input: ActionClaimInput,
  row: ActionRow,
  now: Date
): Promise<ActionRow | null> {
  switch (input.op) {
    case "confirm":
      return await store.claimAction(row.user_id, row.id, {
        from: "proposed",
        // A planned one waits for its time; the minute job runs it
        to: row.run_at === null ? "confirmed" : "scheduled",
        now,
        unexpired: true,
        approve: true,
      })
    case "cancel":
      return await store.claimAction(row.user_id, row.id, {
        from: ["proposed", "scheduled"],
        to: "cancelled",
        now,
      })
    case "undo":
      return await store.claimAction(row.user_id, row.id, {
        from: UNDO_FROM,
        to: "undoing",
        now,
        undoOpen: true,
      })
    case "run":
      return input.by === "scheduler"
        ? await store.claimDue(row.id, "run", now)
        : await store.claimAction(row.user_id, row.id, { from: "scheduled", to: "confirmed", now })
    case "revert":
      return await store.claimDue(row.id, "revert", now)
    case "cancel_revert":
      return await store.dropRevert(row.id, input.manager ? null : row.user_id, now)
  }
}

export const actionClaimStep = createStep(
  "ai-chat-action-claim",
  async (input: ActionClaimInput, { container }) => {
    const store = container.resolve<AiChatModuleService>(AI_CHAT_MODULE)
    const read = await readFor(store, input)
    if (read === null) {
      throw actionNotFound()
    }
    // The minute job and "Şimdi uygula" are no one else's to ask: a person's own, a job's own
    if (input.op === "revert" && input.by !== "scheduler") {
      throw actionNotFound()
    }
    const now = new Date()
    // A run cut short is written as failed first (its undo window as the card showed it)
    const row = isStuck(read, now)
      ? ((await store.failStuck(read.user_id, read.id, {
          cutoff: new Date(now.getTime() - STUCK_MS),
          undo_until: undoUntilOf(read, now),
        })) ?? read)
      : read
    // Clicked twice: the first click's outcome, nothing run again
    if (
      input.by === "person" &&
      ((input.op === "confirm" && row.status === "done") ||
        (input.op === "undo" && row.status === "undone"))
    ) {
      return new StepResponse<ActionClaimed>({ row, repeat: true, was: row.status })
    }
    const def = actionDefOf(row.kind)
    // Asked again now: a role taken away since the card was made runs nothing. The job asks
    // in the run step, so a planned action its person may no longer run is settled as failed
    const asks = input.by === "person" && input.op !== "cancel" && input.op !== "cancel_revert"
    if (asks && (def === null || input.role === null || !mayRun(input.role, def))) {
      throw new MedusaError(MedusaError.Types.FORBIDDEN, "ai.action_forbidden")
    }
    // Taking a return off makes a temporary change stay (PR #697 review O2): an owner or admin,
    // or its own person while their role still makes this change
    const keeps = input.op === "cancel_revert" && !input.manager
    if (keeps && (def === null || input.role === null || !mayRun(input.role, def))) {
      throw new MedusaError(MedusaError.Types.FORBIDDEN, "ai.action_forbidden")
    }
    // A platform support session plans nothing: no one would be there when it runs
    if (
      input.op === "confirm" &&
      (row.run_at !== null || row.revert_at !== null) &&
      isSupportActor(input.user_id)
    ) {
      throw new MedusaError(MedusaError.Types.FORBIDDEN, "ai.action_schedule_forbidden")
    }
    const refusal = refusalOf(row, input.op, now)
    if (refusal !== null) {
      throw conflict(refusal)
    }
    if (needsSecondConfirm(row, input)) {
      // Our own conflict keeps its key (Medusa's CONFLICT answer would replace it)
      throw new ConflictError(SECOND_CONFIRM_REQUIRED)
    }
    const was = row.status
    const claimed = await take(store, input, row, now)
    if (claimed === null) {
      // Another click (or the job) took it between the read and the claim
      throw conflict("ai.action_in_progress")
    }
    return new StepResponse<ActionClaimed>({ row: claimed, repeat: false, was })
  }
)
