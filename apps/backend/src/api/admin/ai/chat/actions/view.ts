import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { PANEL_SCREENS } from "../../../../../lib/ai/assistant/screens"
import {
  actionBlockOf,
  actionIdsIn,
  withActionStates,
} from "../../../../../lib/ai/chat/actions/block"
import type { ActionRow } from "../../../../../lib/ai/chat/actions/block"
import type { Block } from "../../../../../lib/ai/chat/blocks"
import { AI_CHAT_MODULE } from "../../../../../modules/ai-chat"
import type AiChatModuleService from "../../../../../modules/ai-chat/service"
import { chatActionWorkflow } from "../../../../../workflows/ai/chat-actions/workflow"
import type { ActionOp } from "../../../../../workflows/ai/chat-actions/steps"
import { actionNotFound } from "../../../../../workflows/ai/chat-actions/steps"
import { ConflictError } from "../../../../../lib/errors"
import { auditContext } from "../../../../http/audit/context"
import { staffRoleOf } from "../../../../http/staff-guard"
import type { StaffRole } from "../../../../../lib/staff/permissions"
import type { AdminPostChatActionType } from "./validators"

/**
 * The action routes' shared parts (adr/0093 Ek 2026-12-04): an id that
 * reads as one of ours, the card as its row stands, and a click run for
 * the signed-in person with their role read now.
 */

export const CHAT_ACTION_ID = /^aiact_[0-9A-Za-z]{20,40}$/

export const storeOf = (req: AuthenticatedMedusaRequest) =>
  req.scope.resolve<AiChatModuleService>(AI_CHAT_MODULE)

export function actionIdOf(req: AuthenticatedMedusaRequest): string {
  const id = req.params["id"] ?? ""
  if (!CHAT_ACTION_ID.test(id)) {
    throw actionNotFound()
  }
  return id
}

export const cardOf = (row: ActionRow) => actionBlockOf(row, PANEL_SCREENS, new Date())

/** The person's own action, or 404 (another's reads as none). */
export async function ownAction(req: AuthenticatedMedusaRequest): Promise<ActionRow> {
  const row = await storeOf(req).actionFor(req.auth_context.actor_id, actionIdOf(req))
  if (row === null) {
    throw actionNotFound()
  }
  return row
}

/** Brings the cards in these messages' blocks to their rows' state, in one read. */
export async function actionStates(
  req: AuthenticatedMedusaRequest,
  messages: readonly (readonly Block[])[]
): Promise<(blocks: readonly Block[]) => Block[]> {
  const ids = [...new Set(messages.flatMap((blocks) => actionIdsIn(blocks)))]
  if (ids.length === 0) {
    return (blocks) => [...blocks]
  }
  const rows = new Map(
    (await storeOf(req).actionsFor(req.auth_context.actor_id, ids)).map((row) => [row.id, row])
  )
  const now = new Date()
  return (blocks) => withActionStates(blocks, rows, PANEL_SCREENS, now)
}

/** A click (confirm, cancel, undo) run and answered. */
export async function answerClick(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  op: ActionOp
): Promise<void> {
  const id = actionIdOf(req)
  const role = await staffRoleOf(req)
  const userId = req.auth_context.actor_id
  const body = (req.validatedBody ?? {}) as AdminPostChatActionType
  const { result } = await chatActionWorkflow(req.scope).run({
    input: {
      user_id: userId,
      role: role ?? null,
      action_id: id,
      op,
      confirm_twice: body.confirm_twice === true,
      audit: auditContext(req),
      route: `POST /admin/ai/chat/actions/:id/${ROUTE_OPS[op]}`,
      // An owner or admin may take another's plan off from the list ("Planlananlar"), never run it
      manager: (op === "cancel" || op === "cancel_revert") && isManager(role ?? null),
    },
  })
  // Nothing written: the card moved since it was shown; it says so and offers to prepare again
  if (result.error === "ai.action_stale") {
    // Its key reaches the panel (a MedusaError CONFLICT would answer with a fixed line)
    throw new ConflictError("ai.action_stale")
  }
  // A run that started and failed (an undo too) is answered with its card and reply: the
  // card carries the error, the reply is in the conversation; a click refused is a 409 above.
  // Another's plan taken off: its conversation's reply is theirs, not shown here
  const own = result.row.user_id === userId
  res.json({ action: cardOf(result.row), message: own ? result.message : null })
}

/** The path each click is on (`run`: "Şimdi uygula"). */
const ROUTE_OPS: Readonly<Record<ActionOp, string>> = {
  confirm: "confirm",
  cancel: "cancel",
  undo: "undo",
  run: "run-now",
  revert: "revert",
  cancel_revert: "cancel-revert",
}

/** Whoever sees and may cancel every planned action of the shop. */
export const isManager = (role: StaffRole | null): boolean => role === "owner" || role === "admin"
