import type { Executor } from "./legacy-orders"
import type { ItemTallies } from "./types"

// Kinds whose old addresses become 301s (entities.ts); constants, written into the SQL
const ADDRESSED_KINDS =
  "'product', 'category', 'brand', 'page', 'post', 'post_category', 'post_tag'"

/** What moved, counted (adr/0042 Ek 2026-11-27); a picture's key starts with its record's. */
export async function talliesOf(manager: Executor): Promise<ItemTallies> {
  const items = (await manager.execute(
    `SELECT kind, status, count(*)::int AS count FROM migration_item
     WHERE deleted_at IS NULL GROUP BY kind, status`,
    []
  )) as ItemTallies["items"]
  const unpictured = (await manager.execute(
    `SELECT owner.kind, count(DISTINCT owner.id)::int AS count
     FROM migration_item picture
     JOIN migration_item owner ON owner.source = picture.source
       AND owner.kind IN ('product', 'post') AND owner.status = 'done'
       AND owner.source_key = split_part(picture.source_key, ' ', 1)
       AND owner.deleted_at IS NULL
     WHERE picture.kind = 'image' AND picture.status <> 'done' AND picture.deleted_at IS NULL
     GROUP BY owner.kind`,
    []
  )) as ItemTallies["unpictured"]
  const [unaddressed] = (await manager.execute(
    `SELECT count(*)::int AS count FROM migration_item item
     WHERE item.deleted_at IS NULL AND item.status = 'done' AND item.old_url IS NOT NULL
       AND item.target_id IS NOT NULL AND item.kind IN (${ADDRESSED_KINDS})
       AND NOT EXISTS (SELECT 1 FROM migration_url url
         WHERE url.deleted_at IS NULL AND url.entity_id = item.target_id)`,
    []
  )) as { count: number }[]
  const sources = (await manager.execute(
    `SELECT DISTINCT source FROM migration_item WHERE deleted_at IS NULL ORDER BY source`,
    []
  )) as { source: string }[]
  return {
    items,
    unpictured,
    unaddressed: unaddressed?.count ?? 0,
    sources: sources.map((row) => row.source),
  }
}
