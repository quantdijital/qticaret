import { aiFailureOf, postAi } from "@/features/ai/api/suggestions"
import { BASE } from "./chat"
import { actionOf, rowsPageOf } from "./read-action"
import type { ActionRowsPage } from "./read-action"
import { messageOf } from "./read"
import type { ActionBlock, ChatMessage } from "./types"
import { apiFetch } from "@/lib/connection"

/**
 * The action card's routes (`/admin/ai/chat/actions/:id…`, adr/0093 Ek
 * 2026-12-04). A click sends nothing but the id: what runs is what the
 * server kept. A failure keeps the backend's key (`ai.action_stale`) so
 * the card says it in the panel's words.
 */

/** Rows a page of "Tümünü gör" asks for; the route takes at most 100. */
export const ROWS_PAGE = 50

/**
 * A click's path: `run-now` ("Şimdi uygula" on a planned card) and
 * `cancel-revert` (its planned return taken off) are adr/0093 Ek "Planlı eylemler".
 */
export type ActionOp = "confirm" | "cancel" | "undo" | "run-now" | "cancel-revert"

export interface ActionAnswer {
  action: ActionBlock
  /** The reply the server added to the conversation (the outcome); null when none. */
  message: ChatMessage | null
}

const path = (id: string) => `${BASE}/actions/${encodeURIComponent(id)}`

/** A GET that keeps the key of a failure, as `postAi` does for a POST. */
async function read(url: string): Promise<unknown> {
  const response = await apiFetch(url, {
    credentials: "same-origin",
    headers: { accept: "application/json" },
  })
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null
  if (response.ok) {
    return data
  }
  throw aiFailureOf(response.status, data, response.statusText)
}

function answerOf(value: unknown): ActionAnswer {
  const data = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>
  const action = actionOf(data["action"])
  if (!action) {
    throw new Error("chat: no action")
  }
  return { action, message: data["message"] ? messageOf(data["message"]) : null }
}

/** `GET …/actions/:id`: the card as it stands now. */
export async function getAction(id: string): Promise<ActionBlock> {
  return answerOf(await read(path(id))).action
}

/** `GET …/actions/:id/rows`: a page of every row the card holds. */
export async function getActionRows(id: string, offset: number): Promise<ActionRowsPage> {
  return rowsPageOf(await read(`${path(id)}/rows?offset=${offset}&limit=${ROWS_PAGE}`))
}

/**
 * `POST …/actions/:id/{confirm,cancel,undo,run-now,cancel-revert}`: one
 * click, nothing of the change in its body. `twice`: the person answered
 * the card's second question (a wide change, a link off the shop); the
 * server refuses such a card's confirm and run-now without it.
 */
export async function postActionOp(id: string, op: ActionOp, twice = false): Promise<ActionAnswer> {
  return answerOf(await postAi(`${path(id)}/${op}`, twice ? { confirm_twice: true } : {}))
}

/** `GET …/actions/:id/rows?part=result`: a page of the texts a run wrote (`seo.fill_missing`). */
export async function getActionResultRows(id: string, offset: number): Promise<ActionRowsPage> {
  return rowsPageOf(await read(`${path(id)}/rows?part=result&offset=${offset}&limit=${ROWS_PAGE}`))
}
