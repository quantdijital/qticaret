import { serverErrorMessage } from "../../../errors/messages"
import type { PanelScreen } from "../../assistant/screens"
import type { AssistantLocale } from "../../assistant/tools/types"
import type { Block } from "../blocks"
import { ACTION_TITLES, SECOND_CONFIRM, sentence } from "./texts"
import { ACTION_STATUSES, CARD_ROWS } from "./types"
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
  } | null
  error_code: string | null
  expires_at: Date | string
  undo_until: Date | string | null
  created_at: Date | string
}

const iso = (value: Date | string): string => new Date(value).toISOString()

/** The status as it stands now: a proposal past its time is expired. */
export function statusNow(row: Pick<ActionRow, "status" | "expires_at">, now: Date): ActionStatus {
  return row.status === "proposed" && new Date(row.expires_at).getTime() <= now.getTime()
    ? "expired"
    : row.status
}

export const isActionStatus = (value: unknown): value is ActionStatus =>
  typeof value === "string" && (ACTION_STATUSES as readonly string[]).includes(value)

export function actionBlockOf(
  row: ActionRow,
  screens: readonly Pick<PanelScreen, "key" | "label">[],
  now: Date
): ActionBlock {
  const status = statusNow(row, now)
  const preview = row.preview
  const screen =
    preview.screen === null ? undefined : screens.find((each) => each.key === preview.screen)
  const undoOpen =
    status === "done" &&
    row.undo_until !== null &&
    new Date(row.undo_until).getTime() > now.getTime()
  return {
    type: "action",
    action_id: row.id,
    kind: row.kind,
    status,
    title: ACTION_TITLES[row.kind][row.locale],
    summary: preview.summary,
    fields: preview.fields,
    table:
      preview.table === null
        ? null
        : {
            columns: preview.table.columns,
            rows: preview.table.rows.slice(0, CARD_ROWS),
            total_rows: preview.table.total_rows ?? preview.table.rows.length,
            ...(preview.table.currency === undefined ? {} : { currency: preview.table.currency }),
          },
    counts: preview.counts,
    warnings: preview.warnings,
    body: preview.body,
    reversible: preview.reversible,
    expires_at: iso(row.expires_at),
    undo_until: undoOpen && row.undo_until !== null ? iso(row.undo_until) : null,
    result: row.result?.outcome ?? null,
    undo_result: row.result?.undo_outcome ?? null,
    error:
      row.error_code === null
        ? null
        : { code: row.error_code, message: serverErrorMessage(row.error_code, row.locale) },
    screen: screen === undefined ? null : { key: screen.key, label: screen.label },
    target: row.result?.target ?? preview.target,
    second_confirm: secondConfirmOf(preview, row.locale),
  }
}

/** Warnings that make the panel ask a second time with the server's sentence. */
const SECOND_CONFIRM_WARNINGS: ReadonlySet<string> = new Set(["large_change", "all_products"])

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
