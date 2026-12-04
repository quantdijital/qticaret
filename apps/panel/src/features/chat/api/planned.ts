import { queryOptions } from "@tanstack/react-query"
import type { QueryClient } from "@tanstack/react-query"
import { sdk } from "@/lib/sdk"
import { BASE } from "./chat"
import { ACTION_ID, STATUSES, kindOf, timeOf } from "./read-action"
import { bagOf, listOf, textOf } from "./read-parts"
import type { ActionStatus, PlannedAction, PlannedList } from "./types"

/**
 * "Planlananlar" (`GET /admin/ai/chat/scheduled`, adr/0093 Ek "Planlı
 * eylemler"): planned actions still ahead, then those settled in the last
 * week; one's own, or the whole shop's for an owner or an admin. The
 * route answers one list (50 at most), no pages. Read strictly: a row
 * whose id or state the panel does not know is left out; a newer kind
 * reads with the server's title.
 */

export const PLANNED_KEY = ["ai-chat", "planned"] as const

const CONVERSATION_ID = /^[A-Za-z0-9_-]{1,80}$/

function errorOf(value: unknown): PlannedAction["error"] {
  const error = bagOf(value)
  const code = textOf(error?.["code"])
  return error && code !== "" ? { code, message: textOf(error["message"]) } : null
}

function plannedOf(value: unknown): PlannedAction | null {
  const row = bagOf(value)
  const id = row?.["action_id"]
  const kind = kindOf(row?.["kind"])
  const status = row?.["status"]
  if (
    !row ||
    typeof id !== "string" ||
    !ACTION_ID.test(id) ||
    kind === null ||
    !STATUSES.has(status as ActionStatus)
  ) {
    return null
  }
  const conversation = textOf(row["conversation_id"])
  const scheduleText = textOf(row["schedule_text"])
  const by = textOf(row["by"])
  return {
    action_id: id,
    kind,
    title: textOf(row["title"]),
    summary: textOf(row["summary"]),
    status: status as ActionStatus,
    schedule_text: scheduleText === "" ? null : scheduleText,
    run_at: timeOf(row["run_at"]),
    revert_at: timeOf(row["revert_at"]),
    ran_at: timeOf(row["ran_at"]),
    error: errorOf(row["error"]),
    mine: row["mine"] === true,
    by: by === "" ? null : by,
    orphaned: row["orphaned"] === true,
    conversation_id: CONVERSATION_ID.test(conversation) ? conversation : null,
    can_cancel: row["can_cancel"] === true,
    can_cancel_revert: row["can_cancel_revert"] === true,
    can_run_now: row["can_run_now"] === true,
  }
}

/** The route's answer; anything not of its shape reads as an empty list of one's own. */
export function plannedListOf(value: unknown): PlannedList {
  const data = bagOf(value)
  return {
    scope: data?.["scope"] === "all" ? "all" : "own",
    actions: listOf(data?.["actions"]).flatMap((each) => plannedOf(each) ?? []),
  }
}

export async function getPlanned(): Promise<PlannedList> {
  return plannedListOf(await sdk.client.fetch(`${BASE}/scheduled`))
}

export const plannedQuery = () =>
  queryOptions({
    queryKey: PLANNED_KEY,
    queryFn: getPlanned,
    staleTime: 30_000,
    retry: false,
  })

export const HAS_PLANS = "ai.chat_conversation_has_plans"

/**
 * A conversation's delete refused because a plan still waits in it
 * (409 `ai.chat_conversation_has_plans`): the SDK's error keeps the status
 * and the server's key or sentence in its message; that route's only 409.
 */
export function hasPlans(failure: unknown): boolean {
  const { status, message, code } = (failure ?? {}) as {
    status?: unknown
    message?: unknown
    code?: unknown
  }
  return status === 409 || message === HAS_PLANS || code === HAS_PLANS
}

/** Still ahead: to run, or done with its return to come. */
export const isUpcoming = (item: PlannedAction): boolean =>
  item.status === "scheduled" || item.can_cancel_revert

/** A click on a card or a row changed a planned action: the list reads again. */
export function refreshPlanned(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: PLANNED_KEY })
}
