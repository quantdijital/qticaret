/**
 * The chat page's records as the backend answers them
 * (`/admin/ai/chat/*`). A reply is a list of blocks: plain text, a table,
 * a chart, or links to the panel's own screens. The numbers of a table or
 * chart are computed on the server, never written by the model.
 */

export interface Conversation {
  id: string
  title: string
  created_at: string
  updated_at: string
}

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

export type Block = TextBlock | TableBlock | ChartBlock | ScreensBlock

export interface ChatMessage {
  id: string
  role: "user" | "assistant"
  created_at: string
  blocks: Block[]
  /** A reply's follow-up questions, offered as buttons under the last one; left out when none. */
  suggestions?: string[]
}

/**
 * A step of a turn on its way, as the stream sends it: the server's own
 * words (never the model's), and the finished step's words when it is
 * worth listing.
 */
export interface ChatStep {
  kind: "thinking" | "tool"
  tool?: string
  label: string
  done?: string
}

export interface ChatTurnAnswer {
  conversation: Conversation
  user_message: ChatMessage
  message: ChatMessage
}

export interface ConversationPage {
  conversations: Conversation[]
  count: number
}

export interface ConversationDetail {
  conversation: Conversation
  messages: ChatMessage[]
}

/** The longest message the box takes, as the route does. */
export const MESSAGE_MAX = 4000
/** The longest title a conversation takes, as the route does. */
export const TITLE_MAX = 120
