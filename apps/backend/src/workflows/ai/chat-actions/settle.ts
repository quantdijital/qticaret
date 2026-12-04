import { PANEL_SCREENS } from "../../../lib/ai/assistant/screens"
import type { AssistantLocale } from "../../../lib/ai/assistant/tools/types"
import { revertPending } from "../../../lib/ai/chat/actions/block"
import type { ActionRow } from "../../../lib/ai/chat/actions/block"
import { DEFAULT_ZONE, scheduleText } from "../../../lib/ai/chat/actions/schedule"
import { ACTION_TITLES } from "../../../lib/ai/chat/actions/texts"
import { UNDO_TTL_MS } from "../../../lib/ai/chat/actions/types"
import type { Block } from "../../../lib/ai/chat/blocks"
import { serverErrorMessage } from "../../../lib/errors/messages"
import type { ActionSettle } from "../../../modules/ai-chat/actions-store"
import type { ActionBy, ActionClaimed, ActionOp } from "./claim"
import { actionDefOf } from "./registry"
import type { ActionRunResult } from "./steps"
import { runsNothing, undoUntil } from "./steps"

/**
 * How a claimed action ends (adr/0093 Ek 2026-12-04, Ek "Planlı
 * eylemler"): what its row is written as, and the reply the conversation
 * gets. A planned run ends as a click's would, with when it ran; a planned
 * return as an undo's; a run that may have a planned return offers no
 * "Geri al" (the plan puts it back), and a failed one keeps the plan only
 * for what it wrote.
 */

const FAILED: Readonly<Record<AssistantLocale, string>> = {
  tr: "İşlem uygulanamadı: {reason}",
  en: "The change was not made: {reason}",
}

const PARTLY: Readonly<Record<AssistantLocale, string>> = {
  tr: " {n} kayıt uygulanamadı ya da o arada değiştiği için atlandı.",
  en: " {n} records failed or were left as they changed meanwhile.",
}

const HALFWAY: Readonly<Record<AssistantLocale, string>> = {
  tr: " Yazılan kayıtlar Geri al ile geri alınabilir.",
  en: " What was written can be taken back with Undo.",
}

const HALFWAY_PLANNED: Readonly<Record<AssistantLocale, string>> = {
  tr: " Yazılan kayıtlar planlanan dönüş saatinde eski haline getirilecek.",
  en: " What was written goes back at the planned return time.",
}

const PLANNED: Readonly<Record<AssistantLocale, string>> = {
  tr: "Planlandı: {plan}. Sohbet kapalı olsa da zamanı gelince uygulanır; sonucu bildirim olarak gelir.",
  en: "Planned: {plan}. It runs at its time even with the chat closed; the outcome comes as a notification.",
}

const PLAN_CANCELLED: Readonly<Record<AssistantLocale, string>> = {
  tr: "Plan iptal edildi; hiçbir şey değişmedi.",
  en: "The plan was cancelled; nothing changed.",
}

const REVERT_CANCELLED: Readonly<Record<AssistantLocale, string>> = {
  tr: "Eski haline dönüş planı iptal edildi; değişiklik yerinde kalır.",
  en: "The planned return was cancelled; the change stays.",
}

const REVERT_FAILED: Readonly<Record<AssistantLocale, string>> = {
  tr: "Planlanan eski haline dönüş yapılamadı: {reason}",
  en: "The planned return could not be made: {reason}",
}

export function settleOf(
  input: { claimed: ActionClaimed; ran: ActionRunResult; op: ActionOp; by?: ActionBy },
  now: Date
): ActionSettle | null {
  const { claimed, ran, op } = input
  // Kept with what it wrote: the card says who made the run (no column; browser walk 2026-12-04)
  const ranBy = input.by ?? "person"
  const row = claimed.row
  if (claimed.repeat || runsNothing(op, row)) {
    return null
  }
  const undoable = actionDefOf(row.kind)?.undoable ?? false
  if (op === "undo" || op === "revert") {
    // Not taken back: the action is as it was (done, or failed mid-way), with no undo left
    return ran.outcome === null
      ? {
          status: claimed.was,
          error_code: ran.error,
          undo_until: null,
          result: row.result,
          ...(op === "revert" ? { revert_at: null } : {}),
        }
      : {
          status: "undone",
          result: { ...row.result, undo_outcome: ran.outcome },
          undo_until: null,
          error_code: null,
        }
  }
  if (ran.outcome === null) {
    // Failed mid-way: what it wrote stays undoable. A planned return is kept for it, so it
    // still goes back at its time (PR #697 review: a return never silently vanishes); with
    // none planned, "Geri al" for the usual window
    const partial = undoable && ran.undo !== null
    const returns = partial && row.revert_at !== null
    return {
      status: "failed",
      error_code: ran.error ?? "ai.action_failed",
      undo_until: partial && !returns ? new Date(now.getTime() + UNDO_TTL_MS) : null,
      ...(partial ? { result: { undo: ran.undo, ran_by: ranBy } } : {}),
      ...(returns ? {} : { revert_at: null }),
    }
  }
  // A planned return stands for "Geri al"; one that has nothing to put back is dropped
  const returns = row.revert_at !== null && undoable && ran.undo !== null && ran.outcome.changed > 0
  return {
    status: "done",
    error_code: null,
    result: {
      outcome: ran.outcome,
      undo: ran.undo,
      ...(ran.target === null ? {} : { target: ran.target }),
      ran_by: ranBy,
    },
    undo_until: returns ? null : undoUntil(undoable, ran.outcome, now),
    ran_at: now,
    ...(returns ? {} : { revert_at: null }),
  }
}

const textBlock = (text: string): { blocks: Block[]; model_context: { text: string } } => ({
  blocks: [{ type: "text", text }],
  model_context: { text },
})

/** The reply for an op that ran nothing (a plan made or taken off); null when none is due. */
function quietReply(row: ActionRow, op: ActionOp, now: Date) {
  const locale = row.locale
  if (op === "confirm" && row.status === "scheduled") {
    const plan = scheduleText(row, row.preview.zone ?? DEFAULT_ZONE, locale, now) ?? ""
    return textBlock(PLANNED[locale].replace("{plan}", plan))
  }
  if (op === "cancel" && row.run_at !== null && row.approved_at !== null) {
    return textBlock(PLAN_CANCELLED[locale])
  }
  if (op === "cancel_revert") {
    return textBlock(REVERT_CANCELLED[locale])
  }
  return null
}

export function replyOf(
  row: ActionRow,
  ran: ActionRunResult,
  op: ActionOp,
  by: ActionBy,
  now: Date
): { blocks: Block[]; model_context: { text: string } } | null {
  if (runsNothing(op, row)) {
    return quietReply(row, op, now)
  }
  const locale = row.locale
  const outcome = ran.outcome
  // A stale card at a click is answered by the route alone: nothing was done, the card says
  // why. Nobody is at the screen for a planned run: the conversation is told
  if (outcome === null && ran.error === "ai.action_stale" && by === "person") {
    return null
  }
  const reason = serverErrorMessage(ran.error ?? "ai.action_failed", locale)
  const text =
    outcome === null
      ? op === "revert"
        ? REVERT_FAILED[locale].replace("{reason}", reason)
        : FAILED[locale].replace("{reason}", reason) +
          (row.status !== "failed"
            ? ""
            : revertPending(row, row.status)
              ? HALFWAY_PLANNED[locale]
              : row.undo_until !== null
                ? HALFWAY[locale]
                : "")
      : outcome.text +
        (outcome.failed > 0 ? PARTLY[locale].replace("{n}", String(outcome.failed)) : "")
  const screen = PANEL_SCREENS.find((each) => each.key === row.preview.screen)
  const blocks: Block[] = [
    { type: "text", text },
    ...(screen === undefined || outcome === null
      ? []
      : [{ type: "screens" as const, screens: [{ key: screen.key, label: screen.label }] }]),
  ]
  return { blocks, model_context: { text: `[${ACTION_TITLES[row.kind].en}: ${text}]` } }
}
