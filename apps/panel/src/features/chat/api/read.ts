import { areChoices } from "../choices"
import { actionOf } from "./read-action"
import {
  SCREEN_KEY,
  bagOf,
  columnOf,
  columnsOf,
  currencyOf,
  listOf,
  rowsOf,
  textOf,
} from "./read-parts"
import type {
  Block,
  ChatMessage,
  ChatStep,
  Conversation,
  ConversationDetail,
  ConversationPage,
} from "./types"

/**
 * A body read into the page's records: anything that is not of the shape
 * agreed is dropped, so a block the page does not know (a newer backend)
 * is skipped rather than drawn wrong.
 */

const CHARTS = new Set(["line", "bar", "pie"])
/** A shop note's longest text (backend `NOTE_LIMITS.text`). */
const NOTE_CHARS = 300

function blockOf(value: unknown): Block | null {
  const block = bagOf(value)
  if (!block) {
    return null
  }
  if (block["type"] === "action") {
    return actionOf(block)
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
  if (block["type"] === "note_suggestion") {
    // One line, as the server keeps it (300 at most); one past its limit is not ours
    const text = textOf(block["text"]).trim()
    return text === "" || Array.from(text).length > NOTE_CHARS || /[\r\n]/.test(text)
      ? null
      : { type: "note_suggestion", text }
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
/** The records one reply offers to pick from at most (backend `choices.ts` `MAX_CHOICES`). */
const MAX_CHOICES = 6
const SUGGESTION_CHARS = 120
const STEP_LABEL_CHARS = 80

export function messageOf(value: unknown): ChatMessage | null {
  const message = bagOf(value)
  const role = message?.["role"]
  const id = message?.["id"]
  if ((role !== "user" && role !== "assistant") || typeof id !== "string") {
    return null
  }
  const lines = listOf(message?.["suggestions"])
    .filter((each): each is string => typeof each === "string" && each.trim() !== "")
    .map((each) => each.slice(0, SUGGESTION_CHARS))
  // The records a name fitted are offered whole (six at most); questions three
  const suggestions = lines.slice(0, areChoices(lines) ? MAX_CHOICES : MAX_SUGGESTIONS)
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
