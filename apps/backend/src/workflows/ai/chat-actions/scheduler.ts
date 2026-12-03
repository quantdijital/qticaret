import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { secondConfirmOf, undoUntilOf } from "../../../lib/ai/chat/actions/block"
import { SCHEDULE_REMIND_MS, STUCK_MS } from "../../../lib/ai/chat/actions/types"
import { errorSummary, logger } from "../../../lib/logging"
import type { StaffRole } from "../../../lib/staff/permissions"
import { isSupportActor } from "../../../lib/support-access/session"
import { AI_CHAT_MODULE } from "../../../modules/ai-chat"
import type AiChatModuleService from "../../../modules/ai-chat/service"
import { STAFF_ROLES_MODULE } from "../../../modules/staff-roles"
import type StaffRolesModuleService from "../../../modules/staff-roles/service"
import { notifyApprover, tellInterrupted } from "./notify"
import { chatActionWorkflow } from "./workflow"

/**
 * The minute job's work (adr/0093 Ek "Planlı eylemler"): planned actions
 * whose time came run, and planned returns put back, through the same
 * workflow as a click, on the approver's behalf with their role read now
 * (a user removed or without a role has none: nothing runs, it settles
 * failed). Each is taken by one conditional statement, so a second run of
 * the job, a restart or a click at the same moment never runs it twice.
 * Before a wide change (one its card asked twice for) the approver is
 * reminded about an hour ahead. Nothing here is reachable by a request.
 */

/** Due actions taken in one run, of each sort; the rest wait for the next minute. */
export const SCHEDULE_BATCH = 10

export const SCHEDULER_ROUTE = "job ai-chat-scheduled-actions"

export interface SchedulerRun {
  ran: string[]
  reverted: string[]
  reminded: string[]
  /** Taken by another run (or a click) first, or refused: nothing done by this run. */
  skipped: string[]
  /** Cut short earlier (the server stopped mid-way): closed as failed, told. */
  interrupted: string[]
}

/**
 * The approver's role now: null when they are no longer a user, a
 * platform support session, or without a role. Read without the first
 * owner's claim (a shop with no staff yet makes no one owner here).
 */
export async function approverRole(
  container: Pick<MedusaContainer, "resolve">,
  userId: string
): Promise<StaffRole | null> {
  if (isSupportActor(userId)) {
    return null
  }
  const users = await container
    .resolve(Modules.USER)
    .listUsers({ id: userId }, { select: ["id"], take: 1 })
  if (users.length === 0) {
    return null
  }
  const roles = await container
    .resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
    .rolesOf([userId])
  return roles.get(userId) ?? null
}

async function runOne(
  container: MedusaContainer,
  due: { id: string; user_id: string },
  op: "run" | "revert"
): Promise<boolean> {
  try {
    // In the try: one approver unread skips one action, not the minute (review D1)
    const role = await approverRole(container, due.user_id)
    await chatActionWorkflow(container).run({
      input: {
        user_id: due.user_id,
        role,
        action_id: due.id,
        op,
        by: "scheduler",
        // The approver is the actor; the entry says the system ran it (`executed_by`)
        audit: {
          actor_type: "user",
          actor_id: due.user_id,
          request_id: null,
          ip: null,
          user_agent: null,
        },
        route: SCHEDULER_ROUTE,
      },
    })
    return true
  } catch (error) {
    // Taken first by another run or a click (`ai.action_in_progress`), or no longer due
    logger.info({
      event: "ai.scheduled_action_skipped",
      actionId: due.id,
      op,
      err: errorSummary(error),
    })
    return false
  }
}

/**
 * Planned runs and returns cut short (the server stopped mid-way) closed
 * as failed, as a click on them would, and their approver and the team
 * told (PR #697 review O3): what a run wrote still goes back at its
 * planned return, or by "Geri al".
 */
async function closeStuck(container: MedusaContainer, now: Date): Promise<string[]> {
  const store = container.resolve<AiChatModuleService>(AI_CHAT_MODULE)
  const closed: string[] = []
  for (const row of await store.stuckPlans(new Date(now.getTime() - STUCK_MS), SCHEDULE_BATCH)) {
    try {
      const failed = await store.failStuck(row.user_id, row.id, {
        cutoff: new Date(now.getTime() - STUCK_MS),
        undo_until: undoUntilOf(row, now),
      })
      if (failed !== null) {
        const role = await approverRole(container, row.user_id)
        await tellInterrupted(
          container,
          failed,
          role !== null,
          row.status === "undoing" ? "revert" : "run"
        )
        closed.push(row.id)
      }
    } catch (error) {
      logger.warn({
        event: "ai.scheduled_action_stuck_unclosed",
        actionId: row.id,
        err: errorSummary(error),
      })
    }
  }
  return closed
}

export async function runDueActions(
  container: MedusaContainer,
  now: Date = new Date()
): Promise<SchedulerRun> {
  const store = container.resolve<AiChatModuleService>(AI_CHAT_MODULE)
  const result: SchedulerRun = { ran: [], reverted: [], reminded: [], skipped: [], interrupted: [] }
  result.interrupted = await closeStuck(container, now)
  for (const row of await store.dueReminders(now, SCHEDULE_REMIND_MS, 50)) {
    // Marked for every planned one, told only for a wide change: once each
    if (
      (await store.markReminded(row.id, now)) &&
      secondConfirmOf(row.preview, row.locale) !== null
    ) {
      await notifyApprover(container, row, "reminder", {
        run_at: row.run_at === null ? null : new Date(row.run_at).toISOString(),
      })
      result.reminded.push(row.id)
    }
  }
  for (const due of await store.dueActions("run", now, SCHEDULE_BATCH)) {
    ;((await runOne(container, due, "run")) ? result.ran : result.skipped).push(due.id)
  }
  for (const due of await store.dueActions("revert", now, SCHEDULE_BATCH)) {
    ;((await runOne(container, due, "revert")) ? result.reverted : result.skipped).push(due.id)
  }
  return result
}
