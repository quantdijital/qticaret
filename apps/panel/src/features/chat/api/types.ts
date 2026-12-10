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
  // adr/0093 Ek 2026-12-06: the four kinds after the first eight
  | "seo.fill_missing"
  | "campaigns.create_draft"
  | "menus.edit"
  | "content.update_draft"

/**
 * A card's kind as read: one the panel knows, or a newer server's it does
 * not yet; that one draws the card's general parts alone (every word on
 * it is the server's), never dropped.
 */
export type ActionKindName = ActionKind | (string & Record<never, never>)

export type ActionStatus =
  | "proposed"
  /** Approved to run at its planned time; the server's minute job runs it (adr/0093 Ek "Planlı eylemler"). */
  | "scheduled"
  | "confirmed"
  | "done"
  | "failed"
  | "cancelled"
  | "expired"
  | "undoing"
  | "undone"

/** A card's planned times (adr/0093 Ek "Planlı eylemler"); its sentence is the server's. */
export interface ActionSchedule {
  /** When it runs; null: on the click. */
  run_at: string | null
  /** When it is put back by itself; null: none planned. */
  revert_at: string | null
  /** "Cuma 12 Aralık 09:00'da uygulanacak · Pazartesi 15 Aralık 09:00'da eski haline dönecek". */
  text: string
}

export interface ActionTable {
  columns: Column[]
  rows: Row[]
  /** Every row the action holds; more than `rows`: "Tümünü gör" reads the rest. */
  total_rows: number
  currency?: string
}

/** A text a run wrote that no one read before (`seo.fill_missing`): record, field, text. */
export interface OutcomeLine {
  record: string
  field: string
  text: string
}

export interface ActionOutcome {
  text: string
  changed: number
  failed: number
  /** The first written texts (`seo.fill_missing`); absent for every other kind. */
  lines?: OutcomeLine[]
  /** Every written text; more than `lines`: "Tümünü gör" reads them (`rows?part=result`). */
  lines_total?: number
}

export type ActionTargetType = "product" | "promotion" | "content" | "order" | "campaign" | "menu"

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
  kind: ActionKindName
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
  target: { type: ActionTargetType; id: string } | null
  /**
   * The hosts off the shop a link this action adds goes to (`menus.edit`;
   * several comma-joined): drawn apart above the card. Null or absent: none.
   */
  external_link?: { host: string } | null
  /**
   * The server's question asked once more before a wide change ("Bu geniş kapsamlı bir
   * değişiklik: … Onaylıyor musunuz?"); null: none. Absent from a backend before it.
   */
  second_confirm?: { text: string } | null
  /** Its planned times; null (or absent from an older backend) when it has none. */
  schedule?: ActionSchedule | null
  /** "Şimdi uygula" is offered: a planned action not yet run, the person's own. */
  can_run_now?: boolean
  /** "Geri dönüşü iptal et" is offered: done, its planned return still ahead. */
  can_cancel_revert?: boolean
  /** Who made the run: the person's own click or the job at its time; absent when not known. */
  ran_by?: "person" | "scheduler"
}

/**
 * A lasting rule the reply offers to keep as a shop note (adr/0093 Ek
 * 2026-12-06): the server's checked sentence, sent to an owner or an admin
 * alone. Nothing is kept until the person saves it.
 */
export interface NoteSuggestionBlock {
  type: "note_suggestion"
  text: string
}

/**
 * A row of "Planlananlar" (`GET /admin/ai/chat/scheduled`): one's own
 * planned actions, or the whole shop's for an owner or an admin.
 */
export interface PlannedAction {
  action_id: string
  kind: ActionKindName
  title: string
  summary: string
  status: ActionStatus
  schedule_text: string | null
  run_at: string | null
  revert_at: string | null
  ran_at: string | null
  error: { code: string; message: string } | null
  mine: boolean
  /** Another's: who approved it; null for one's own and an orphaned one. */
  by: string | null
  /** Its approver is no longer on the team: an owner or an admin sees and may cancel it. */
  orphaned: boolean
  /** One's own only: another's conversation is not linked. */
  conversation_id: string | null
  can_cancel: boolean
  can_cancel_revert: boolean
  can_run_now: boolean
}

export interface PlannedList {
  /** "all": an owner or an admin sees the whole shop's. */
  scope: "own" | "all"
  actions: PlannedAction[]
}

export type Block =
  TextBlock | TableBlock | ChartBlock | ScreensBlock | ActionBlock | NoteSuggestionBlock

export interface ChatMessage {
  id: string
  role: "user" | "assistant"
  created_at: string
  blocks: Block[]
  /** A reply's follow-up questions, offered as buttons under the last one; left out when none. */
  suggestions?: string[]
  /**
   * The shop notes the reply was given (a turn's answer only; not kept with
   * the message): above 0, a quiet line says they were used.
   */
  notes_used?: number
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
