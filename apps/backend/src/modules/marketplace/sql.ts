import { generateEntityId } from "@medusajs/framework/utils"
import type { AttributeMap } from "../../lib/marketplaces/mapping"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { CategoryRow, RemoteId } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"

/**
 * The module's own SQL, run inside the service's transactions. Every row
 * belongs to a channel and a market within it (docs/entegrasyonlar/
 * pazaryeri-standardi.md §4); the Turkish channels have the one market,
 * `default`, which is all this code writes and reads for now.
 */

export const MARKET = DEFAULT_MARKET

export interface Executor {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

export interface CategoryMapRow {
  category_id: string
  remote_category_id: RemoteId
  attribute_map: AttributeMap
}

export const MAP_FIELDS = ["category_id", "remote_category_id", "attribute_map"] as const

const CHUNK = 500

/**
 * A tree read now that holds less than half the categories cached is
 * Trendyol's slip (a partial answer), not half the marketplace closing
 * (security review D1): its categories are written, none removed, and the
 * channel says why and keeps the size (`catalog_pending_count`). The same
 * size read again the next time is the marketplace's real tree: applied.
 */
export const SHRINK_FLOOR = 0.5

export const isSuspiciousShrink = (previous: number, next: number): boolean =>
  previous > 0 && next < previous * SHRINK_FLOOR

export async function countCategories(
  manager: Executor,
  channel: MarketplaceChannelName
): Promise<number> {
  const [row] = (await manager.execute(
    `SELECT count(*)::int AS count FROM marketplace_category
      WHERE channel = ? AND market = ? AND deleted_at IS NULL`,
    [channel, MARKET]
  )) as { count: number }[]
  return row?.count ?? 0
}

/** The suspicious tree's size held by the last refresh, read locked; null when none. */
export async function pendingCount(
  manager: Executor,
  channel: MarketplaceChannelName
): Promise<number | null> {
  const [row] = (await manager.execute(
    `SELECT catalog_pending_count FROM marketplace_channel
      WHERE channel = ? AND market = ? AND deleted_at IS NULL FOR UPDATE`,
    [channel, MARKET]
  )) as { catalog_pending_count: number | null }[]
  return row?.catalog_pending_count ?? null
}

/** The rows added, or changed in place (their cached attributes kept). */
export async function upsertCategories(
  manager: Executor,
  channel: MarketplaceChannelName,
  rows: readonly CategoryRow[],
  at: Date
): Promise<void> {
  for (let start = 0; start < rows.length; start += CHUNK) {
    const chunk = rows.slice(start, start + CHUNK)
    await manager.execute(
      `INSERT INTO marketplace_category
         (id, channel, market, remote_id, parent_remote_id, name, path, leaf,
          seen_at, created_at, updated_at)
       VALUES ${chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}
       ON CONFLICT (channel, market, remote_id) WHERE deleted_at IS NULL DO UPDATE SET
         parent_remote_id = EXCLUDED.parent_remote_id, name = EXCLUDED.name,
         path = EXCLUDED.path, leaf = EXCLUDED.leaf, seen_at = EXCLUDED.seen_at,
         updated_at = EXCLUDED.updated_at`,
      chunk.flatMap((row) => [
        generateEntityId(undefined, "mpcat"),
        channel,
        MARKET,
        row.remote_id,
        row.parent_remote_id,
        row.name,
        row.path,
        row.leaf,
        at,
        at,
        at,
      ])
    )
  }
}

/**
 * Categories the refresh at `at` did not see: the marketplace no longer
 * has them. `seen_at`, not `updated_at`: storing a leaf's attributes
 * touches the row without the tree having held it.
 */
export async function removeCategoriesBefore(
  manager: Executor,
  channel: MarketplaceChannelName,
  at: Date
): Promise<number> {
  const removed = (await manager.execute(
    `DELETE FROM marketplace_category
      WHERE channel = ? AND market = ? AND seen_at < ? RETURNING id`,
    [channel, MARKET, at]
  )) as unknown[]
  return removed.length
}

/**
 * The channel's catalogue state; `at` null keeps the last good refresh's
 * time, `pending` undefined the suspicious size held (a failed read).
 */
export async function writeChannel(
  manager: Executor,
  channel: MarketplaceChannelName,
  state: { at: Date | null; error: string | null; pending?: number | null }
): Promise<void> {
  const keepPending = state.pending === undefined
  await manager.execute(
    `INSERT INTO marketplace_channel
       (id, channel, market, enabled, catalog_refreshed_at, catalog_error,
        catalog_pending_count, created_at, updated_at)
     VALUES (?, ?, ?, false, ?, ?, ?, now(), now())
     ON CONFLICT (channel, market) WHERE deleted_at IS NULL DO UPDATE SET
       catalog_refreshed_at = COALESCE(EXCLUDED.catalog_refreshed_at,
                                       marketplace_channel.catalog_refreshed_at),
       catalog_error = EXCLUDED.catalog_error,
       catalog_pending_count = CASE WHEN ?::boolean
         THEN marketplace_channel.catalog_pending_count
         ELSE EXCLUDED.catalog_pending_count END,
       updated_at = now()`,
    [
      generateEntityId(undefined, "mpch"),
      channel,
      MARKET,
      state.at,
      state.error,
      state.pending ?? null,
      keepPending,
    ]
  )
}

/**
 * Our category's mapping written in one statement (security review D3):
 * the row before is read locked, then the new one inserted or, when a
 * mapping is there (made meanwhile too), updated in place; never two rows,
 * never a unique-index error. `null` removes it. Returns the one before.
 */
export async function writeMap(
  manager: Executor,
  channel: MarketplaceChannelName,
  categoryId: string,
  next: Omit<CategoryMapRow, "category_id"> | null
): Promise<CategoryMapRow | null> {
  if (!next) {
    const [removed] = (await manager.execute(
      `DELETE FROM marketplace_category_map
        WHERE channel = ? AND market = ? AND category_id = ? AND deleted_at IS NULL
        RETURNING ${MAP_FIELDS.join(", ")}`,
      [channel, MARKET, categoryId]
    )) as CategoryMapRow[]
    return removed ?? null
  }
  const [previous] = (await manager.execute(
    `SELECT ${MAP_FIELDS.join(", ")} FROM marketplace_category_map
      WHERE channel = ? AND market = ? AND category_id = ? AND deleted_at IS NULL
      FOR UPDATE`,
    [channel, MARKET, categoryId]
  )) as CategoryMapRow[]
  await manager.execute(
    `INSERT INTO marketplace_category_map
       (id, channel, market, category_id, remote_category_id, attribute_map,
        created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?::jsonb, now(), now())
     ON CONFLICT (channel, market, category_id) WHERE deleted_at IS NULL DO UPDATE SET
       remote_category_id = EXCLUDED.remote_category_id,
       attribute_map = EXCLUDED.attribute_map, updated_at = now()`,
    [
      generateEntityId(undefined, "mpmap"),
      channel,
      MARKET,
      categoryId,
      next.remote_category_id,
      JSON.stringify(next.attribute_map),
    ]
  )
  return previous ?? null
}
