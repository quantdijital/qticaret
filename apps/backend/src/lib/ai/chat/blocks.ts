import type { ActionBlock } from "./actions/types"

/**
 * What a chat message is made of (adr/0093 §3; the panel's contract): a
 * list of blocks the server builds. Text is plain (a blank line is a
 * paragraph, a line starting with "- " a list item, `**bold**`; nothing
 * else is drawn and nothing is a link). A table's and a chart's rows are
 * taken from a tool's stored result, never from the model's words.
 */

export type CellFormat = "text" | "number" | "money" | "percent" | "date"

export interface Column {
  key: string
  label: string
  format: CellFormat
}

export type Cell = string | number | null
export type Row = Record<string, Cell>

export interface TextBlock {
  type: "text"
  text: string
}

export interface TableBlock {
  type: "table"
  title: string
  columns: Column[]
  rows: Row[]
  currency?: string
}

export type ChartKind = "line" | "bar" | "pie"

export interface ChartBlock {
  type: "chart"
  chart: ChartKind
  title: string
  x: Column
  series: Column[]
  rows: Row[]
  currency?: string
}

export interface ScreensBlock {
  type: "screens"
  screens: { key: string; label: string }[]
}

// adr/0093 Ek 2026-12-04: an approved action's card, built by the server from its stored row
export type { ActionBlock } from "./actions/types"

/**
 * adr/0093 Ek 2026-12-06: a note the assistant offers to keep among the
 * shop's notes ("Mağaza notları"). Nothing is kept by the server: the
 * panel shows the text with "Notlara ekle", and only that click keeps it
 * (`POST /admin/ai/notes`, `source: "assistant"`). Only in an owner's or
 * an admin's reply; its text passed the note's own gate (one line, at most
 * 300 characters, no personal data).
 */
export interface NoteSuggestionBlock {
  type: "note_suggestion"
  text: string
}

export type Block =
  TextBlock | TableBlock | ChartBlock | ScreensBlock | ActionBlock | NoteSuggestionBlock

/** The most a block holds (the contract's numbers) and a turn shows. */
export const CHAT_CAPS = {
  tableRows: 50,
  tableColumns: 8,
  chartPoints: 100,
  chartSeries: 4,
  pieSlices: 8,
  /** Charts in one reply; a third is refused with a message. */
  charts: 2,
  /** Tables and charts in one reply together. */
  shown: 6,
  title: 120,
  /** The longest text a cell keeps. */
  cellText: 200,
  /** Follow-up questions under a reply, and the longest one. */
  suggestions: 3,
  suggestionChars: 80,
} as const

/** A title as it is kept: one line, trimmed, never over the limit. */
export const titleOf = (text: string): string =>
  Array.from(text.replace(/\s+/g, " ").trim()).slice(0, CHAT_CAPS.title).join("")

/** A conversation's title from its first message: its first 60 characters. */
export const CONVERSATION_TITLE_CHARS = 60
export const conversationTitle = (message: string): string => {
  const line = message.replace(/\s+/g, " ").trim()
  const chars = Array.from(line)
  return chars.length <= CONVERSATION_TITLE_CHARS
    ? line
    : `${chars.slice(0, CONVERSATION_TITLE_CHARS).join("").trimEnd()}…`
}
