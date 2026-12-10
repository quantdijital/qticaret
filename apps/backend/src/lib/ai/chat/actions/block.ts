import { serverErrorMessage } from "../../../errors/messages"
import type { PanelScreen } from "../../assistant/screens"
import type { AssistantLocale } from "../../assistant/tools/types"
import type { Block } from "../blocks"
import { DEFAULT_ZONE, scheduleText } from "./schedule"
import { tensed } from "./tense"
import { ACTION_TITLES, SECOND_CONFIRM, sentence } from "./texts"
import { ACTION_STATUSES, CARD_LINES, CARD_ROWS, STUCK_MS, UNDO_TTL_MS } from "./types"
import type { ActionBlock, ActionKind, ActionOutcome, ActionPreview, ActionStatus } from "./types"

/**
 * The action card as the panel draws it (adr/0093 Ek 2026-12-04): made
 * from the stored row alone, so a reload shows the state it is in now and
 * the card shows exactly what is kept. A proposal past its time reads as
 * expired whatever its column says.
 */

/** An action as the store keeps it (`ai_chat_action`). */
export interface ActionRow {
  id: string
  user_id: string
  conversation_id: string
  message_id: string
  kind: ActionKind
  locale: AssistantLocale
  payload: Record<string, unknown>
  preview: ActionPreview
  status: ActionStatus
  result: {
    outcome?: ActionOutcome
    undo?: Record<string, unknown> | null
    undo_outcome?: ActionOutcome
    target?: ActionBlock["target"]
    /** Who made the run (browser walk 2026-12-04): its own "Şimdi uygula", or the job at its time. */
    ran_by?: ActionRanBy
  } | null
  error_code: string | null
  expires_at: Date | string
  undo_until: Date | string | null
  /** adr/0093 Ek "Planlı eylemler": planned run and return, when it ran, the reminder sent. */
  run_at: Date | string | null
  revert_at: Date | string | null
  ran_at: Date | string | null
  reminded_at: Date | string | null
  approved_at: Date | string | null
  created_at: Date | string
  /** Moves with every state change and every product a click writes: its sign of life. */
  updated_at: Date | string
}

/** The person's click ("Şimdi uygula", or approving one that runs now) or the job at its time. */
export type ActionRanBy = "person" | "scheduler"

/**
 * The card as sent: `ran_by` once it has run and the row says who made
 * the run (a row kept before it carries none and the card leaves it out).
 */
export type ActionCard = ActionBlock & { ran_by?: ActionRanBy }

const iso = (value: Date | string): string => new Date(value).toISOString()

/** A click's run with no sign of life for `STUCK_MS`: the server stopped mid-way. */
export const isStuck = (row: Pick<ActionRow, "status" | "updated_at">, now: Date): boolean =>
  (row.status === "confirmed" || row.status === "undoing") &&
  new Date(row.updated_at).getTime() + STUCK_MS <= now.getTime()

/**
 * Until when "Geri al" stands, now: the row's own, or for a run cut short
 * that kept what it wrote, the window opened when it became stuck (the
 * same however late it is read or claimed).
 */
export function undoUntilOf(
  row: Pick<ActionRow, "status" | "updated_at" | "undo_until" | "result">,
  now: Date
): Date | null {
  if (isStuck(row, now)) {
    return row.result?.undo === undefined || row.result.undo === null
      ? null
      : new Date(new Date(row.updated_at).getTime() + STUCK_MS + UNDO_TTL_MS)
  }
  return row.undo_until === null ? null : new Date(row.undo_until)
}

/** The status as it stands now: a proposal past its time is expired, a stuck run failed. */
export function statusNow(
  row: Pick<ActionRow, "status" | "expires_at" | "updated_at">,
  now: Date
): ActionStatus {
  if (isStuck(row, now)) {
    return "failed"
  }
  return row.status === "proposed" && new Date(row.expires_at).getTime() <= now.getTime()
    ? "expired"
    : row.status
}

/** "Geri al" is open: done (or failed with what it wrote kept) and in its window. */
export function undoOpenOf(
  row: Pick<ActionRow, "status" | "expires_at" | "updated_at" | "undo_until" | "result">,
  now: Date
): boolean {
  const status = statusNow(row, now)
  const until = undoUntilOf(row, now)
  return (status === "done" || status === "failed") && until !== null && until > now
}

export const isActionStatus = (value: unknown): value is ActionStatus =>
  typeof value === "string" && (ACTION_STATUSES as readonly string[]).includes(value)

/** A result as the card carries it: its written lines' first few and their count. */
export function outcomeOnCard(outcome: ActionOutcome | null): ActionOutcome | null {
  if (outcome?.lines === undefined) {
    return outcome
  }
  return {
    ...outcome,
    lines: outcome.lines.slice(0, CARD_LINES),
    lines_total: outcome.lines.length,
  }
}

export function actionBlockOf(
  row: ActionRow,
  screens: readonly Pick<PanelScreen, "key" | "label">[],
  now: Date
): ActionCard {
  const status = statusNow(row, now)
  const ranBy = row.result?.ran_by
  const preview = row.preview
  const screen =
    preview.screen === null ? undefined : screens.find((each) => each.key === preview.screen)
  const undoUntil = undoOpenOf(row, now) ? undoUntilOf(row, now) : null
  const errorCode =
    row.error_code ?? (status === "failed" && isStuck(row, now) ? "ai.action_interrupted" : null)
  const words = tensed(
    status,
    row.locale,
    preview.summary,
    preview.table?.rows.slice(0, CARD_ROWS) ?? []
  )
  const zone = preview.zone ?? DEFAULT_ZONE
  const planned = scheduleText({ ...row, status }, zone, row.locale, now)
  return {
    type: "action",
    action_id: row.id,
    kind: row.kind,
    status,
    title: ACTION_TITLES[row.kind][row.locale],
    summary: words.summary,
    fields: preview.fields,
    table:
      preview.table === null
        ? null
        : {
            columns: preview.table.columns,
            rows: words.rows,
            total_rows: preview.table.total_rows ?? preview.table.rows.length,
            ...(preview.table.currency === undefined ? {} : { currency: preview.table.currency }),
          },
    counts: preview.counts,
    warnings: preview.warnings,
    body: preview.body,
    reversible: preview.reversible,
    expires_at: iso(row.expires_at),
    undo_until: undoUntil === null ? null : iso(undoUntil),
    result: outcomeOnCard(row.result?.outcome ?? null),
    undo_result: row.result?.undo_outcome ?? null,
    error:
      errorCode === null
        ? null
        : { code: errorCode, message: serverErrorMessage(errorCode, row.locale) },
    screen: screen === undefined ? null : { key: screen.key, label: screen.label },
    target: row.result?.target ?? preview.target,
    second_confirm: secondConfirmOf(preview, row.locale),
    external_link: preview.external_link ?? null,
    schedule:
      planned === null
        ? null
        : {
            run_at: row.run_at === null ? null : iso(row.run_at),
            revert_at: row.revert_at === null ? null : iso(row.revert_at),
            text: planned,
          },
    can_run_now: status === "scheduled",
    can_cancel_revert: revertPending(row, status),
    ...(ranBy === "person" || ranBy === "scheduler" ? { ran_by: ranBy } : {}),
  }
}

/** A planned return still ahead: done, its undo kept, its time set. */
export const revertPending = (
  row: Pick<ActionRow, "revert_at" | "result">,
  status: ActionStatus
): boolean =>
  (status === "done" || status === "failed") &&
  row.revert_at !== null &&
  row.result?.undo !== undefined &&
  row.result.undo !== null

/** Warnings that make the panel ask a second time with the server's sentence. */
const SECOND_CONFIRM_WARNINGS: ReadonlySet<string> = new Set([
  "large_change",
  "all_products",
  // A menu link off the shop (PR #701 security review C1)
  "external_link",
])

export function secondConfirmOf(
  preview: Pick<ActionPreview, "summary" | "warnings">,
  locale: AssistantLocale
): ActionBlock["second_confirm"] {
  return preview.warnings.some((each) => SECOND_CONFIRM_WARNINGS.has(each.code))
    ? { text: sentence(SECOND_CONFIRM, locale, { summary: preview.summary }) }
    : null
}

/**
 * A kept message's blocks with every action card brought to its row's
 * state now; a card whose row is gone (the person's own, deleted with the
 * conversation) is left out.
 */
export function withActionStates(
  blocks: readonly Block[],
  rows: ReadonlyMap<string, ActionRow>,
  screens: readonly Pick<PanelScreen, "key" | "label">[],
  now: Date
): Block[] {
  return blocks.flatMap((block): Block[] => {
    if (block.type !== "action") {
      return [block]
    }
    const row = rows.get(block.action_id)
    return row === undefined ? [] : [actionBlockOf(row, screens, now)]
  })
}

/** The action ids a list of blocks carries. */
export const actionIdsIn = (blocks: readonly Block[]): string[] =>
  blocks.flatMap((block) => (block.type === "action" ? [block.action_id] : []))
