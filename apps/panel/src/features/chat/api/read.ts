import type {
  Block,
  CellFormat,
  ChatMessage,
  ChatStep,
  Column,
  Conversation,
  ConversationDetail,
  ConversationPage,
  Row,
} from "./types"

/**
 * A body read into the page's records: anything that is not of the shape
 * agreed is dropped, so a block the page does not know (a newer backend)
 * is skipped rather than drawn wrong.
 */

type Bag = Record<string, unknown>

const FORMATS = new Set<CellFormat>(["text", "number", "money", "percent", "date"])
const CHARTS = new Set(["line", "bar", "pie"])
// Our own map's keys only, as the side assistant keeps them
const SCREEN_KEY = /^[A-Za-z0-9._-]{1,100}$/
const CURRENCY = /^[A-Za-z]{3}$/
const MAX_ROWS = 100
const MAX_COLUMNS = 8

const bagOf = (value: unknown): Bag | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Bag) : null

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const textOf = (value: unknown): string => (typeof value === "string" ? value : "")

function columnOf(value: unknown): Column | null {
  const column = bagOf(value)
  const key = column?.["key"]
  if (typeof key !== "string" || key === "") {
    return null
  }
  const format = column?.["format"]
  return {
    key,
    label: textOf(column?.["label"]) || key,
    format: FORMATS.has(format as CellFormat) ? (format as CellFormat) : "text",
  }
}

const columnsOf = (value: unknown): Column[] =>
  listOf(value)
    .flatMap((each) => columnOf(each) ?? [])
    .slice(0, MAX_COLUMNS)

function rowsOf(value: unknown): Row[] {
  return listOf(value)
    .slice(0, MAX_ROWS)
    .flatMap((each): Row[] => {
      const row = bagOf(each)
      if (!row) {
        return []
      }
      return [
        Object.fromEntries(
          Object.entries(row).map(([key, cell]) => [
            key,
            typeof cell === "string" || (typeof cell === "number" && Number.isFinite(cell))
              ? cell
              : null,
          ])
        ),
      ]
    })
}

const currencyOf = (value: unknown): { currency?: string } =>
  typeof value === "string" && CURRENCY.test(value) ? { currency: value.toUpperCase() } : {}

function blockOf(value: unknown): Block | null {
  const block = bagOf(value)
  if (!block) {
    return null
  }
  if (block["type"] === "text") {
    const text = textOf(block["text"])
    return text.trim() === "" ? null : { type: "text", text }
  }
  if (block["type"] === "table") {
    const columns = columnsOf(block["columns"])
    return columns.length === 0
      ? null
      : {
          type: "table",
          title: textOf(block["title"]),
          columns,
          rows: rowsOf(block["rows"]),
          ...currencyOf(block["currency"]),
        }
  }
  if (block["type"] === "chart") {
    const x = columnOf(block["x"])
    const series = columnsOf(block["series"]).slice(0, 4)
    const chart = block["chart"]
    if (!x || series.length === 0 || typeof chart !== "string" || !CHARTS.has(chart)) {
      return null
    }
    return {
      type: "chart",
      chart: chart as "line" | "bar" | "pie",
      title: textOf(block["title"]),
      x,
      series,
      rows: rowsOf(block["rows"]),
      ...currencyOf(block["currency"]),
    }
  }
  if (block["type"] === "screens") {
    const screens = listOf(block["screens"]).flatMap((each) => {
      const screen = bagOf(each)
      const key = screen?.["key"]
      return typeof key === "string" && SCREEN_KEY.test(key)
        ? [{ key, label: textOf(screen?.["label"]) }]
        : []
    })
    return screens.length === 0 ? null : { type: "screens", screens }
  }
  return null
}

export function conversationOf(value: unknown): Conversation | null {
  const conversation = bagOf(value)
  const id = conversation?.["id"]
  if (typeof id !== "string" || id === "") {
    return null
  }
  const created = textOf(conversation?.["created_at"])
  return {
    id,
    title: textOf(conversation?.["title"]),
    created_at: created,
    updated_at: textOf(conversation?.["updated_at"]) || created,
  }
}

const MAX_SUGGESTIONS = 3
const SUGGESTION_CHARS = 120
const STEP_LABEL_CHARS = 80

export function messageOf(value: unknown): ChatMessage | null {
  const message = bagOf(value)
  const role = message?.["role"]
  const id = message?.["id"]
  if ((role !== "user" && role !== "assistant") || typeof id !== "string") {
    return null
  }
  const suggestions = listOf(message?.["suggestions"])
    .filter((each): each is string => typeof each === "string" && each.trim() !== "")
    .slice(0, MAX_SUGGESTIONS)
    .map((each) => each.slice(0, SUGGESTION_CHARS))
  return {
    id,
    role,
    created_at: textOf(message?.["created_at"]),
    blocks: listOf(message?.["blocks"]).flatMap((each) => blockOf(each) ?? []),
    ...(suggestions.length === 0 ? {} : { suggestions }),
  }
}

/** A streamed step; null when it is not one (the page then keeps the step it shows). */
export function stepOf(value: unknown): ChatStep | null {
  const step = bagOf(value)
  const kind = step?.["kind"]
  const label = step?.["label"]
  if ((kind !== "thinking" && kind !== "tool") || typeof label !== "string" || label === "") {
    return null
  }
  const tool = step?.["tool"]
  const done = step?.["done"]
  return {
    kind,
    ...(typeof tool === "string" ? { tool } : {}),
    label: label.slice(0, STEP_LABEL_CHARS),
    ...(typeof done === "string" && done !== "" ? { done: done.slice(0, STEP_LABEL_CHARS) } : {}),
  }
}

export function pageOf(value: unknown): ConversationPage {
  const body = bagOf(value)
  const conversations = listOf(body?.["conversations"]).flatMap(
    (each) => conversationOf(each) ?? []
  )
  const count = body?.["count"]
  return { conversations, count: typeof count === "number" ? count : conversations.length }
}

export function detailOf(value: unknown): ConversationDetail {
  const body = bagOf(value)
  const conversation = conversationOf(body?.["conversation"])
  if (!conversation) {
    throw new Error("chat: no conversation")
  }
  return {
    conversation,
    messages: listOf(body?.["messages"]).flatMap((each) => messageOf(each) ?? []),
  }
}
