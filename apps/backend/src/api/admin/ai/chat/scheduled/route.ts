import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { isStuck } from "../../../../../lib/ai/chat/actions/block"
import { DEFAULT_ZONE, scheduleText } from "../../../../../lib/ai/chat/actions/schedule"
import { pastSummary, hasRun } from "../../../../../lib/ai/chat/actions/tense"
import { ACTION_TITLES } from "../../../../../lib/ai/chat/actions/texts"
import { serverErrorMessage } from "../../../../../lib/errors/messages"
import type { ScheduledRow } from "../../../../../modules/ai-chat/schedule-store"
import { staffRoleOf } from "../../../../http/staff-guard"
import { isManager, storeOf } from "../actions/view"

/** Planned actions the list shows at most. */
const LIST_SIZE = 50

/** A staff member as the list names them: their name, else their address. */
async function namesOf(
  req: AuthenticatedMedusaRequest,
  ids: readonly string[]
): Promise<Map<string, string>> {
  if (ids.length === 0) {
    return new Map()
  }
  const users = await req.scope
    .resolve(Modules.USER)
    .listUsers({ id: [...ids] }, { select: ["id", "first_name", "last_name", "email"] })
  return new Map(
    users.map((user) => [
      user.id,
      [user.first_name, user.last_name].filter(Boolean).join(" ") || user.email,
    ])
  )
}

function itemOf(
  row: ScheduledRow,
  who: { mine: boolean; by: string | null; orphaned: boolean },
  now: Date
) {
  const { mine, by, orphaned } = who
  const status = isStuck(row, now) ? "failed" : row.status
  // Done, or a run failed mid-way that kept what it wrote; a return cut short is over
  const revertAhead =
    (status === "done" || status === "failed") &&
    row.status !== "undoing" &&
    row.revert_at !== null &&
    row.has_undo
  const code =
    row.error_code ?? (status === "failed" && isStuck(row, now) ? "ai.action_interrupted" : null)
  return {
    action_id: row.id,
    kind: row.kind,
    title: ACTION_TITLES[row.kind][row.locale],
    summary: hasRun(status) ? pastSummary(row.summary, row.locale) : row.summary,
    status,
    schedule_text: scheduleText({ ...row, status }, row.zone ?? DEFAULT_ZONE, row.locale, now),
    run_at: row.run_at === null ? null : new Date(row.run_at).toISOString(),
    revert_at: row.revert_at === null ? null : new Date(row.revert_at).toISOString(),
    ran_at: row.ran_at === null ? null : new Date(row.ran_at).toISOString(),
    error: code === null ? null : { code, message: serverErrorMessage(code, row.locale) },
    mine,
    // Another's: who approved it (their conversation is not linked). Orphaned: its approver
    // left the team; the system still makes its return, a manager may cancel it (review C1)
    by: mine || orphaned ? null : by,
    orphaned,
    conversation_id: mine ? row.conversation_id : null,
    can_cancel: status === "scheduled",
    can_cancel_revert: revertAhead,
    can_run_now: mine && status === "scheduled",
  }
}

/**
 * GET /admin/ai/chat/scheduled (adr/0093 Ek "Planlı eylemler"): the
 * "Planlananlar" list: planned actions still ahead (to run, or to be put
 * back), then those settled in the last week. One's own; an owner or an
 * admin sees the whole shop's, with who approved each. Runs nothing.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const userId = req.auth_context.actor_id
  const all = isManager((await staffRoleOf(req)) ?? null)
  const now = new Date()
  const rows = await storeOf(req).scheduledActions(all ? null : userId, now, LIST_SIZE)
  const others = [...new Set(rows.map((row) => row.user_id).filter((id) => id !== userId))]
  const names = await namesOf(req, others)
  res.json({
    scope: all ? "all" : "own",
    actions: rows.map((row) => {
      const mine = row.user_id === userId
      const by = names.get(row.user_id) ?? null
      return itemOf(row, { mine, by, orphaned: !mine && by === null }, now)
    }),
  })
}
