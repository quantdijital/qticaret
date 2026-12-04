import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { sectionQuery, useSaveSection } from "@/features/settings/api/sections"
import { sdk } from "@/lib/sdk"

/**
 * "Mağaza notları" (adr/0093 Ek 2026-12-06): the shop's short notes the
 * chat and the side assistant read on every turn. Every role reads them;
 * the owner and admins write. The server checks each note again (300
 * characters, 30 notes, 4,000 in all, no personal data).
 */

export interface ShopNote {
  id: string
  text: string
  /** `person`: written here; `assistant`: offered in the chat, kept on a click. */
  source: "person" | "assistant"
  /** Who last changed it; null when that person has left. */
  updated_by_name: string | null
  created_at: string
  updated_at: string
}

export interface ShopNoteLimits {
  text: number
  count: number
  total: number
}

/** The limits as the server holds them, until its answer comes. */
export const NOTE_LIMITS: ShopNoteLimits = { text: 300, count: 30, total: 4_000 }

/** The two switches: "Notları kullan" and "Metin üretiminde de kullan". */
export interface AiNotesSettings {
  enabled: boolean
  in_texts: boolean
}

const KEY = ["ai", "notes"] as const

export const aiNotesQuery = () =>
  queryOptions({
    queryKey: KEY,
    queryFn: () =>
      sdk.client.fetch<{ notes: ShopNote[]; limits: ShopNoteLimits }>("/admin/ai/notes"),
  })

export const aiNotesSettingsQuery = () => sectionQuery<AiNotesSettings>("ai_notes")

export const useSaveAiNotesSettings = () => useSaveSection<AiNotesSettings>("ai_notes")

/** A note's length in characters (code points), as the server counts it. */
export const noteLength = (text: string): number => Array.from(text).length

/** Adds, changes or deletes a note; the list is read again after each. */
export function useShopNoteWrite() {
  const client = useQueryClient()
  const done = () => client.invalidateQueries({ queryKey: KEY })
  const add = useMutation({
    mutationFn: (input: { text: string; source?: ShopNote["source"] }) =>
      sdk.client.fetch<{ note: ShopNote }>("/admin/ai/notes", { method: "POST", body: input }),
    onSuccess: done,
  })
  const update = useMutation({
    mutationFn: (input: { id: string; text: string }) =>
      sdk.client.fetch<{ note: ShopNote }>(`/admin/ai/notes/${encodeURIComponent(input.id)}`, {
        method: "POST",
        body: { text: input.text },
      }),
    onSuccess: done,
  })
  const remove = useMutation({
    mutationFn: (id: string) =>
      sdk.client.fetch<{ id: string; deleted: boolean }>(
        `/admin/ai/notes/${encodeURIComponent(id)}`,
        { method: "DELETE" }
      ),
    onSuccess: done,
  })
  return { add, update, remove }
}
