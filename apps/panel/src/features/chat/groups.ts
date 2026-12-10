import type { Conversation } from "./api/types"

/** The list's headings: today, the last 7 days, anything older. */
export type ConversationGroup = "today" | "week" | "older"

const DAY_MS = 86_400_000

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

export function groupOf(updatedAt: string, now: Date): ConversationGroup {
  const at = new Date(updatedAt).getTime()
  const today = startOfDay(now)
  if (Number.isNaN(at) || at >= today) {
    return "today"
  }
  return at >= today - 7 * DAY_MS ? "week" : "older"
}

/** The conversations under their headings, the order they came in kept; an empty heading is left out. */
export function groupConversations(
  conversations: readonly Conversation[],
  now: Date = new Date()
): { group: ConversationGroup; items: Conversation[] }[] {
  const order: ConversationGroup[] = ["today", "week", "older"]
  return order
    .map((group) => ({
      group,
      items: conversations.filter((each) => groupOf(each.updated_at, now) === group),
    }))
    .filter((each) => each.items.length > 0)
}
