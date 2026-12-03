import { noteTextOf } from "../../../../lib/ai/notes/limits"
import { AI_CHAT_MODULE } from "../../../../modules/ai-chat"
import type AiChatModuleService from "../../../../modules/ai-chat/service"
import type { AuditedResource, Resolver, Snapshot } from "../types"
import { ID } from "../types"

/**
 * "Mağaza notları" (adr/0093 Ek 2026-12-06): a note's text and source
 * before and after. The text holds no personal data (the store refuses a
 * note that reads as some). A new note is found by its text, folded as the
 * store keeps it.
 */

const notes = (scope: Resolver) => scope.resolve(AI_CHAT_MODULE) as AiChatModuleService

const noteSnapshot = (note: { text: string; source: string } | undefined): Snapshot =>
  note ? { text: note.text, source: note.source } : {}

async function byId(scope: Resolver, id: string): Promise<Snapshot> {
  const rows = await notes(scope).listNotes()
  return noteSnapshot(rows.find((row) => row.id === id))
}

async function byText(scope: Resolver, body: unknown): Promise<Snapshot> {
  const { text } = (body ?? {}) as { text?: unknown }
  if (typeof text !== "string") {
    return {}
  }
  const folded = noteTextOf(text)
  if ("error" in folded) {
    return {}
  }
  // Oldest first: of two notes with one text, the one just added is the last
  const rows = await notes(scope).listNotes()
  return noteSnapshot([...rows].reverse().find((row) => row.text === folded.text))
}

export const AI_NOTE_RESOURCES: readonly AuditedResource[] = [
  {
    method: "POST",
    route: "POST /admin/ai/notes",
    pattern: /^\/admin\/ai\/notes$/i,
    resourceType: "ai_shop_note",
    resourceId: () => null,
    snapshot: ({ scope, body }) => byText(scope, body),
  },
  ...(["POST", "DELETE"] as const).map((method) => ({
    method,
    route: `${method} /admin/ai/notes/:id`,
    pattern: new RegExp(`^/admin/ai/notes/(?<id>${ID})$`, "i"),
    resourceType: "ai_shop_note",
    resourceId: (params: Record<string, string>) => params["id"] ?? null,
    snapshot: ({ scope, params }: { scope: Resolver; params: Record<string, string> }) =>
      byId(scope, params["id"] ?? ""),
  })),
]
