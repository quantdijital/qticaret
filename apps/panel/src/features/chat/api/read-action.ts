import {
  SCREEN_KEY,
  bagOf,
  columnsOf,
  countOf,
  currencyOf,
  listOf,
  rowsOf,
  textOf,
} from "./read-parts"
import type {
  ActionBlock,
  ActionKind,
  ActionOutcome,
  ActionStatus,
  ActionTable,
  ActionWarning,
  Column,
  Row,
} from "./types"

/**
 * An action card as the server sends it (adr/0093 Ek 2026-12-04), read
 * strictly: a kind or a status the panel does not know, or an id that is
 * not one of ours, drops the card rather than offering a button on it.
 */

export const KINDS: ReadonlySet<ActionKind> = new Set<ActionKind>([
  "products.update_prices",
  "products.update_stock",
  "products.set_status",
  "products.update_fields",
  "products.assign",
  "promotions.create_code",
  "content.create_draft",
  "orders.add_note",
])
export const STATUSES: ReadonlySet<ActionStatus> = new Set<ActionStatus>([
  "proposed",
  "scheduled",
  "confirmed",
  "done",
  "failed",
  "cancelled",
  "expired",
  "undoing",
  "undone",
])
const TARGETS = new Set(["product", "promotion", "content", "order"])
// The server's ids (`aiact_` and a ULID), as its routes take them
export const ACTION_ID = /^aiact_[0-9A-Za-z]{20,40}$/
const KEY = /^[a-z_]+(\.[a-z_]+)*$/
const MAX_FIELDS = 12
const MAX_WARNINGS = 8
const BODY_CHARS = 2000

export const timeOf = (value: unknown): string | null =>
  typeof value === "string" && !Number.isNaN(new Date(value).getTime()) ? value : null

function outcomeOf(value: unknown): ActionOutcome | null {
  const outcome = bagOf(value)
  return outcome
    ? {
        text: textOf(outcome["text"]),
        changed: countOf(outcome["changed"]),
        failed: countOf(outcome["failed"]),
      }
    : null
}

const fieldsOf = (value: unknown): ActionBlock["fields"] =>
  listOf(value)
    .flatMap((each) => {
      const field = bagOf(each)
      const label = textOf(field?.["label"])
      return label === "" ? [] : [{ label, value: textOf(field?.["value"]) }]
    })
    .slice(0, MAX_FIELDS)

const warningsOf = (value: unknown): ActionWarning[] =>
  listOf(value)
    .flatMap((each): ActionWarning[] => {
      const warning = bagOf(each)
      const text = textOf(warning?.["text"])
      const code = textOf(warning?.["code"])
      if (text === "" || !KEY.test(code)) {
        return []
      }
      const count = warning?.["count"]
      return [{ code, text, ...(typeof count === "number" ? { count: countOf(count) } : {}) }]
    })
    .slice(0, MAX_WARNINGS)

function tableOf(value: unknown): ActionTable | null {
  const table = bagOf(value)
  const columns = columnsOf(table?.["columns"])
  if (!table || columns.length === 0) {
    return null
  }
  const rows = rowsOf(table["rows"])
  return {
    columns,
    rows,
    total_rows: Math.max(rows.length, countOf(table["total_rows"])),
    ...currencyOf(table["currency"]),
  }
}

function errorOf(value: unknown): ActionBlock["error"] {
  const error = bagOf(value)
  const code = textOf(error?.["code"])
  return error && code !== "" ? { code, message: textOf(error["message"]) } : null
}

function screenOf(value: unknown): ActionBlock["screen"] {
  const screen = bagOf(value)
  const key = screen?.["key"]
  return typeof key === "string" && SCREEN_KEY.test(key)
    ? { key, label: textOf(screen?.["label"]) }
    : null
}

function targetOf(value: unknown): ActionBlock["target"] {
  const target = bagOf(value)
  const type = target?.["type"]
  const id = target?.["id"]
  return typeof type === "string" && TARGETS.has(type) && typeof id === "string" && id !== ""
    ? { type: type as NonNullable<ActionBlock["target"]>["type"], id }
    : null
}

/** An `action` block, or null when it is not one the panel can offer buttons on. */
export function actionOf(value: unknown): ActionBlock | null {
  const block = bagOf(value)
  const id = block?.["action_id"]
  const kind = block?.["kind"]
  const status = block?.["status"]
  const expires = timeOf(block?.["expires_at"])
  if (
    !block ||
    typeof id !== "string" ||
    !ACTION_ID.test(id) ||
    !KINDS.has(kind as ActionKind) ||
    !STATUSES.has(status as ActionStatus) ||
    expires === null
  ) {
    return null
  }
  const counts = bagOf(block["counts"])
  const body = textOf(block["body"])
  return {
    type: "action",
    action_id: id,
    kind: kind as ActionKind,
    status: status as ActionStatus,
    title: textOf(block["title"]),
    summary: textOf(block["summary"]),
    fields: fieldsOf(block["fields"]),
    table: tableOf(block["table"]),
    counts: {
      targets: countOf(counts?.["targets"]),
      changed: countOf(counts?.["changed"]),
      unchanged: countOf(counts?.["unchanged"]),
      skipped: countOf(counts?.["skipped"]),
    },
    warnings: warningsOf(block["warnings"]),
    body: body === "" ? null : body.slice(0, BODY_CHARS),
    reversible: block["reversible"] === true,
    expires_at: expires,
    undo_until: timeOf(block["undo_until"]),
    result: outcomeOf(block["result"]),
    undo_result: outcomeOf(block["undo_result"]),
    error: errorOf(block["error"]),
    screen: screenOf(block["screen"]),
    target: targetOf(block["target"]),
    ...secondConfirmOf(block),
    ...plannedOf(block),
  }
}

/**
 * The planned times and their buttons (adr/0093 Ek "Planlı eylemler"):
 * kept when the server sends them, left out from a backend before them.
 */
function plannedOf(
  block: Record<string, unknown>
): Pick<ActionBlock, "schedule" | "can_run_now" | "can_cancel_revert" | "ran_by"> {
  const planned: Pick<ActionBlock, "schedule" | "can_run_now" | "can_cancel_revert" | "ran_by"> = {}
  if ("schedule" in block) {
    const schedule = bagOf(block["schedule"])
    const text = textOf(schedule?.["text"])
    planned.schedule =
      schedule && text !== ""
        ? {
            run_at: timeOf(schedule["run_at"]),
            revert_at: timeOf(schedule["revert_at"]),
            text,
          }
        : null
  }
  if ("can_run_now" in block) {
    planned.can_run_now = block["can_run_now"] === true
  }
  if ("can_cancel_revert" in block) {
    planned.can_cancel_revert = block["can_cancel_revert"] === true
  }
  const ranBy = block["ran_by"]
  if (ranBy === "person" || ranBy === "scheduler") {
    planned.ran_by = ranBy
  }
  return planned
}

/** The server's second question: kept when it is one, null when it says none, left out when absent. */
function secondConfirmOf(block: Record<string, unknown>): Pick<ActionBlock, "second_confirm"> {
  if (!("second_confirm" in block)) {
    return {}
  }
  const text = textOf(bagOf(block["second_confirm"])?.["text"])
  return { second_confirm: text === "" ? null : { text } }
}

export interface ActionRowsPage {
  columns: Column[]
  rows: Row[]
  count: number
  currency?: string
}

/** A page of the rows route (`{ columns, rows, count, currency? }`). */
export function rowsPageOf(value: unknown): ActionRowsPage {
  const page = bagOf(value)
  const rows = rowsOf(page?.["rows"])
  return {
    columns: columnsOf(page?.["columns"]),
    rows,
    count: Math.max(rows.length, countOf(page?.["count"])),
    ...currencyOf(page?.["currency"]),
  }
}
