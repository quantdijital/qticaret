import { generateEntityId } from "@medusajs/framework/utils"
import type { Executor } from "./legacy-orders"
import type { InventoryUrl } from "./types"

// Records written in one statement at most
const CHUNK = 200

/**
 * Adds old addresses to the inventory (F14.7); one met again gains the
 * new origin, the larger click count and the record a later run tied it
 * to. The owner's decision is never touched.
 */
export async function addUrlsWith(manager: Executor, urls: readonly InventoryUrl[]) {
  // One statement may not touch a row twice: an address met twice is one, its clicks the larger
  const merged = new Map<string, InventoryUrl>()
  for (const url of urls) {
    const seen = merged.get(url.address)
    merged.set(url.address, {
      ...url,
      clicks: Math.max(seen?.clicks ?? 0, url.clicks ?? 0),
      entity_type: url.entity_type ?? seen?.entity_type ?? null,
      entity_id: url.entity_id ?? seen?.entity_id ?? null,
    })
  }
  const lines = [...merged.values()]
  for (let start = 0; start < lines.length; start += CHUNK) {
    const chunk = lines.slice(start, start + CHUNK)
    await manager.execute(
      `INSERT INTO migration_url
         (id, address, path, query, origins, clicks, entity_type, entity_id, created_at, updated_at)
       VALUES ${chunk.map(() => "(?, ?, ?, ?, ARRAY[?]::text[], ?, ?, ?, now(), now())").join(", ")}
       ON CONFLICT (address) WHERE deleted_at IS NULL DO UPDATE
         SET origins = ARRAY(SELECT DISTINCT unnest(migration_url.origins || EXCLUDED.origins)),
             clicks = GREATEST(migration_url.clicks, EXCLUDED.clicks),
             entity_type = COALESCE(EXCLUDED.entity_type, migration_url.entity_type),
             entity_id = COALESCE(EXCLUDED.entity_id, migration_url.entity_id),
             updated_at = now()`,
      chunk.flatMap((url) => [
        generateEntityId(undefined, "murl"),
        url.address,
        url.path,
        url.query,
        url.origin,
        url.clicks ?? 0,
        url.entity_type ?? null,
        url.entity_id ?? null,
      ])
    )
  }
}
