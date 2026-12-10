import { CalendarCheck, CalendarClock, CalendarX2, CircleAlert, Undo2 } from "lucide-react"
import type { TFunction } from "i18next"
import { KINDS } from "@/features/chat/api/read-action"
import type { ActionKind } from "@/features/chat/api/types"

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

interface Words {
  key: string
  Icon: typeof CalendarCheck
  tone: string
  /**
   * The server's summary of the records, written at proposal time ("…
   * değişecek"): "lead" opens a reminder of what is still ahead; "plan"
   * follows an event that already happened as its own "Plan: …" sentence.
   */
  summary?: "lead" | "plan"
}

const DANGER = "bg-destructive-soft text-destructive-text"
const WARNING = "bg-warning-soft text-warning-text"
const INFO = "bg-info-soft text-info-text"

/** The approver's own (`data.kind: "ai_action"`), by event. */
const OWN: Readonly<Record<string, Words>> = {
  ran: {
    key: "ran",
    Icon: CalendarCheck,
    tone: "bg-success-soft text-success-text",
    summary: "plan",
  },
  failed: { key: "failed", Icon: CalendarX2, tone: DANGER },
  reverted: { key: "reverted", Icon: Undo2, tone: INFO },
  revert_failed: { key: "revertFailed", Icon: CalendarX2, tone: DANGER },
  reminder: { key: "reminder", Icon: CalendarClock, tone: WARNING, summary: "lead" },
  cancelled: { key: "cancelled", Icon: CalendarX2, tone: INFO },
  revert_cancelled: { key: "revertCancelled", Icon: CalendarX2, tone: INFO },
  interrupted: { key: "interrupted", Icon: CircleAlert, tone: WARNING },
}

/** An owner's or an admin's, for a plan whose approver left (`data.kind: "ai_action_team"`). */
const TEAM: Readonly<Record<string, Words>> = {
  cancelled: { key: "cancelled", Icon: CalendarX2, tone: INFO, summary: "plan" },
  reverted: { key: "reverted", Icon: Undo2, tone: INFO },
  revert_failed: { key: "revertFailed", Icon: CalendarX2, tone: DANGER, summary: "plan" },
  interrupted: { key: "interrupted", Icon: CircleAlert, tone: WARNING, summary: "plan" },
}

// The server's conversation ids (`aichat_` and a ULID or the like): anything else opens the chat page
const CONVERSATION_ID = /^[A-Za-z0-9_-]{1,80}$/

/**
 * The bell's words for a planned chat action (adr/0093 Ek "Planlı
 * eylemler"). `ai.action_*` is its approver's alone: it ran, could not
 * run, was put back (or could not be), runs in about an hour, was
 * cancelled by a manager, or broke off; it opens the conversation it was
 * planned in. `ai.action_team_*` goes to owners and admins when the
 * approver left the team; it opens the chat page ("Planlananlar"). The
 * summary is the server's sentence of the shop's records. Null for any
 * other alert.
 */
export function aiActionAlert(t: TFunction, data: Record<string, unknown>) {
  const team = data["kind"] === "ai_action_team"
  if (data["kind"] !== "ai_action" && !team) {
    return null
  }
  const event = text(data["event"])
  const table = team ? TEAM : OWN
  const words = Object.hasOwn(table, event) ? table[event] : undefined
  if (words === undefined) {
    return null
  }
  const kind = data["action_kind"]
  const title = KINDS.has(kind as ActionKind)
    ? t(`ai.chat.action.kinds.${kind as ActionKind}`)
    : text(data["title"])
  const base = team ? "notifications.aiActionTeam" : "notifications.aiAction"
  const conversation = team ? "" : text(data["conversation_id"])
  const summary = words.summary === undefined ? "" : text(data["summary"])
  const said = t(`${base}.${words.key}.description`)
  return {
    title: t(`${base}.${words.key}.title`, { title }),
    description: (words.summary === "lead"
      ? [summary, said]
      : [said, summary === "" ? "" : t("notifications.aiAction.plan", { summary })]
    )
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
