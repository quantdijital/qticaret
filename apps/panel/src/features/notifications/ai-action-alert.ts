import { CalendarCheck, CalendarClock, CalendarX2, Undo2 } from "lucide-react"
import type { TFunction } from "i18next"
import { KINDS } from "@/features/chat/api/read-action"
import type { ActionKind } from "@/features/chat/api/types"

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

type AiActionEvent = "ran" | "failed" | "reverted" | "revert_failed" | "reminder"

const EVENTS: Readonly<
  Record<AiActionEvent, { key: string; Icon: typeof CalendarCheck; tone: string }>
> = {
  ran: { key: "ran", Icon: CalendarCheck, tone: "bg-success-soft text-success-text" },
  failed: { key: "failed", Icon: CalendarX2, tone: "bg-destructive-soft text-destructive-text" },
  reverted: { key: "reverted", Icon: Undo2, tone: "bg-info-soft text-info-text" },
  revert_failed: {
    key: "revertFailed",
    Icon: CalendarX2,
    tone: "bg-destructive-soft text-destructive-text",
  },
  reminder: { key: "reminder", Icon: CalendarClock, tone: "bg-warning-soft text-warning-text" },
}

const isEvent = (value: unknown): value is AiActionEvent =>
  typeof value === "string" && Object.hasOwn(EVENTS, value)

// The server's conversation ids (`aichat_` and a ULID or the like): anything else opens the chat page
const CONVERSATION_ID = /^[A-Za-z0-9_-]{1,80}$/

/**
 * The bell's words for a planned chat action (adr/0093 Ek "Planlı
 * eylemler", `ai.action_*`, its approver's alone): it ran, could not run,
 * was put back (or could not be), or runs in about an hour; opening the
 * conversation it was planned in. The data the backend writes:
 * `{ kind: "ai_action", event, action_id, conversation_id, action_kind,
 * summary, error_code?, run_at? }`; the summary is the server's sentence of
 * the shop's records. Null for any other alert.
 */
export function aiActionAlert(t: TFunction, data: Record<string, unknown>) {
  const event = data["event"]
  if (data["kind"] !== "ai_action" || !isEvent(event)) {
    return null
  }
  const kind = data["action_kind"]
  const title = KINDS.has(kind as ActionKind)
    ? t(`ai.chat.action.kinds.${kind as ActionKind}`)
    : text(data["title"])
  const summary = text(data["summary"])
  const words = EVENTS[event]
  const conversation = text(data["conversation_id"])
  return {
    title: t(`notifications.aiAction.${words.key}.title`, { title }),
    description: [
      event === "ran" || event === "reminder" ? summary : "",
      t(`notifications.aiAction.${words.key}.description`),
    ]
      .filter(Boolean)
      .join(" "),
    Icon: words.Icon,
    tone: words.tone,
    link: CONVERSATION_ID.test(conversation)
      ? {
          to: "/chat/$conversationId" as const,
          search: {},
          params: { conversationId: conversation },
        }
      : { to: "/chat" as const, search: {}, params: {} },
  }
}
