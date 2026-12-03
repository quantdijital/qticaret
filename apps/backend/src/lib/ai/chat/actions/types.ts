import type { MedusaContainer } from "@medusajs/framework/types"
import type { z } from "@medusajs/framework/zod"
import type { StaffRole } from "../../../staff/permissions"
import type { AssistantLocale } from "../../assistant/tools/types"
import type { Cell, Column } from "../blocks"

/**
 * The chat's approved actions (adr/0093 Ek 2026-12-04): the model proposes,
 * the server works out the exact effect and keeps it, the person approves
 * on a card the server built. Nothing here runs on the model's call: a
 * kind's `execute` runs only from the confirm route, on the stored payload.
 */

/** The closed list of what the chat may prepare. */
export const ACTION_KINDS = [
  "products.update_prices",
  "products.update_stock",
  "products.set_status",
  "products.update_fields",
  "products.assign",
  "promotions.create_code",
  "content.create_draft",
  "orders.add_note",
] as const
export type ActionKind = (typeof ACTION_KINDS)[number]

export const ACTION_STATUSES = [
  "proposed",
  "confirmed",
  "done",
  "failed",
  "cancelled",
  "expired",
  "undoing",
  "undone",
] as const
export type ActionStatus = (typeof ACTION_STATUSES)[number]

/** How long a card waits for its click, and how long "Geri al" is offered. */
export const ACTION_TTL_MS = 15 * 60_000
export const UNDO_TTL_MS = 15 * 60_000
/** Records one action may touch; the card shows the count and the first rows. */
export const MAX_ACTION_TARGETS = 200
/** Rows the card itself carries; the rest through the rows route. */
export const CARD_ROWS = 20
/** Proposals one turn may make; one card a turn is the rule the prompt gives. */
export const MAX_PROPOSALS_PER_TURN = 2
/** Preview rows one action may keep (variants, fields); a wider one is refused. */
export const MAX_PREVIEW_ROWS = 2_000
/**
 * How long a click may run without a sign of life (each product written
 * is one); past it the action reads as failed, interrupted.
 */
export const STUCK_MS = 10 * 60_000

export interface ActionTable {
  columns: Column[]
  rows: Record<string, Cell>[]
  total_rows: number
  currency?: string
}

export interface ActionOutcome {
  text: string
  changed: number
  failed: number
}

/** The card (the panel's contract: scratchpad eylem-sozlesme.md). Built by the server only. */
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
  warnings: { code: string; text: string; count?: number }[]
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
   * A wide or large change (every product, over 50%): the panel asks once
   * more with this server text before it confirms; null for none.
   */
  second_confirm: { text: string } | null
}

/** What a kind's proposal shows; the block is made of it with the action's id and times. */
export interface ActionPreview {
  summary: string
  fields: { label: string; value: string }[]
  /** Every row (at most `MAX_ACTION_TARGETS` products' worth); the card takes the first. */
  table: {
    columns: Column[]
    rows: Record<string, Cell>[]
    currency?: string
    /** Set when the rows were read trimmed (a conversation read takes the first only). */
    total_rows?: number
  } | null
  counts: ActionBlock["counts"]
  warnings: ActionBlock["warnings"]
  body: string | null
  reversible: boolean
  screen: string | null
  target: ActionBlock["target"]
}

export interface ActionContext {
  container: MedusaContainer
  role: StaffRole
  locale: AssistantLocale
  user_id: string
  /** The action's id once kept (confirm and undo); null while proposing. */
  action_id: string | null
  /**
   * While confirming: keeps what is written so far (the undo it needs) on
   * the action's row, so a run cut short can still be undone.
   */
  progress?: (undo: Record<string, unknown>) => Promise<void>
}

/** A proposal made this turn, its id made before its card; kept with the reply. */
export interface ProposedAction {
  id: string
  kind: ActionKind
  locale: AssistantLocale
  payload: Record<string, unknown>
  preview: ActionPreview
  expires_at: Date
}

/** A proposal: what is kept and executed, and what the card shows. */
export interface Proposal {
  /** Normalized, stored, executed as it is: the model cannot change it after the card. */
  payload: Record<string, unknown>
  preview: ActionPreview
}

/** A proposal refused: an error code the model reads (with a hint), never shown as is. */
export interface ProposalRefusal {
  error: string
  hint?: string
  /** Names that fit when one was asked for (a category, a brand…). */
  candidates?: string[]
  /** How many records a too wide selection held. */
  count?: number
}

export type ProposeResult = { ok: true; proposal: Proposal } | ({ ok: false } & ProposalRefusal)

/** What running a kind did; `undo` is what its "Geri al" needs, kept with the result. */
export interface ExecOutcome extends ActionOutcome {
  undo: Record<string, unknown> | null
  target?: ActionBlock["target"]
}

/** The targets changed since the card: nothing was written. */
export const STALE = { stale: true } as const
export type Stale = typeof STALE

export interface ActionKindDef<Params = unknown> {
  kind: ActionKind
  /** The model's parameters for this kind: strict. */
  params: z.ZodType<Params>
  /**
   * The panel route whose permission is this action's (`decide(role, method, path)`),
   * asked when it is proposed and again when it is confirmed.
   */
  permission: readonly ["POST" | "DELETE", string]
  /** A tenant flag the action needs, when its screen needs one. */
  flag?: string
  /** Whether "Geri al" is offered once done (an undo is kept and the kind can run it). */
  undoable: boolean
  propose(context: ActionContext, params: Params): Promise<ProposeResult>
  /** Runs the stored payload; `STALE` when the targets moved since the card (nothing written). */
  execute(context: ActionContext, payload: Record<string, unknown>): Promise<ExecOutcome | Stale>
  undo?(
    context: ActionContext,
    payload: Record<string, unknown>,
    undo: Record<string, unknown>
  ): Promise<ActionOutcome>
}
