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

export type ActionKind =
  | "products.update_prices"
  | "products.update_stock"
  | "products.set_status"
  | "products.update_fields"
  | "products.assign"
  | "promotions.create_code"
  | "content.create_draft"
  | "orders.add_note"

export type ActionStatus =
  "proposed" | "confirmed" | "done" | "failed" | "cancelled" | "expired" | "undoing" | "undone"

export interface ActionTable {
  columns: Column[]
  rows: Row[]
  /** Every row the action holds; more than `rows`: "Tümünü gör" reads the rest. */
  total_rows: number
  currency?: string
}

export interface ActionOutcome {
  text: string
  changed: number
  failed: number
}

export interface ActionWarning {
  code: string
  text: string
  count?: number
}

/**
 * A change the chat prepared and the server worked out (adr/0093 Ek
 * 2026-12-04): every word and number here is the server's, built from the
 * stored action, never the model's. Nothing is written until "Onayla".
 */
export interface ActionBlock {
  type: "action"
  action_id: string
  kind: ActionKind
  status: ActionStatus
  title: string
  summary: string
  fields: { label: string; value: string }[]
  table: ActionTable | null
  counts: { targets: number; changed: number; unchanged: number; skipped: number }
  warnings: ActionWarning[]
  body: string | null
  reversible: boolean
  expires_at: string
  undo_until: string | null
  result: ActionOutcome | null
  undo_result: ActionOutcome | null
  error: { code: string; message: string } | null
  screen: { key: string; label: string } | null
  target: { type: "product" | "promotion" | "content" | "order"; id: string } | null
  /**
   * The server's question asked once more before a wide change ("Bu geniş kapsamlı bir
   * değişiklik: … Onaylıyor musunuz?"); null: none. Absent from a backend before it.
   */
  second_confirm?: { text: string } | null
}

export type Block = TextBlock | TableBlock | ChartBlock | ScreensBlock | ActionBlock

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
