import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type { ShopNoteRow } from "../../../../modules/ai-chat/notes-store"

/**
 * A note as the panel shows it (adr/0093 Ek 2026-12-06): its text, where it
 * came from, and who last changed it by name (null: that person has left,
 * or none is known). Staff ids are not sent.
 */
const nameOf = (id: string | null, names: ReadonlyMap<string, string>): string | null => {
  const name = id === null ? undefined : names.get(id)
  return name === undefined || name === "" ? null : name
}

export const noteView = (row: ShopNoteRow, names: ReadonlyMap<string, string>) => ({
  id: row.id,
  text: row.text,
  source: row.source,
  updated_by_name: nameOf(row.updated_by, names),
  created_at: new Date(row.created_at).toISOString(),
  updated_at: new Date(row.updated_at).toISOString(),
})

/** The staff names of the notes' last editors. */
export async function editorNames(
  container: MedusaContainer,
  rows: readonly ShopNoteRow[]
): Promise<Map<string, string>> {
  const ids = [...new Set(rows.flatMap((row) => (row.updated_by === null ? [] : [row.updated_by])))]
  if (ids.length === 0) {
    return new Map()
  }
  const users = await container
    .resolve(Modules.USER)
    .listUsers({ id: ids }, { select: ["id", "first_name", "last_name"] })
  return new Map(
    users.map((user) => [
      user.id,
      [user.first_name, user.last_name].filter(Boolean).join(" ").trim(),
    ])
  )
}
