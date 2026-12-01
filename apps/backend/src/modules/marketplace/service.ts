import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"
import type { AttributeMap } from "../../lib/marketplaces/mapping"
import type { CategoryAttribute, CategoryRow } from "../../lib/marketplaces/trendyol/catalog"
import { MarketplaceCategory } from "./models/marketplace-category"
import { MarketplaceCategoryMap } from "./models/marketplace-category-map"
import { MarketplaceChannel } from "./models/marketplace-channel"
import type { MarketplaceChannelName } from "./models/marketplace-channel"

interface Executor {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

export interface CachedCategory {
  remote_id: number
  parent_remote_id: number | null
  name: string
  path: string
  leaf: boolean
  attributes: CategoryAttribute[] | null
  attributes_fetched_at: Date | null
}

export interface CategoryMapRow {
  category_id: string
  remote_category_id: number
  attribute_map: AttributeMap
  brand_remote_id: number | null
}

export interface ChannelState {
  catalog_refreshed_at: Date | null
  catalog_error: string | null
}

const CHUNK = 500
const CATEGORY_FIELDS = [
  "remote_id",
  "parent_remote_id",
  "name",
  "path",
  "leaf",
  "attributes",
  "attributes_fetched_at",
] as const
const MAP_FIELDS = [
  "category_id",
  "remote_category_id",
  "attribute_map",
  "brand_remote_id",
] as const

// `%`, `_` and `\` typed in a search are letters, not patterns
const likeWord = (word: string) => `%${word.replace(/[\\%_]/g, (char) => `\\${char}`)}%`

/**
 * The shop's marketplace channels, their category cache and our
 * categories' mappings (adr/0092, docs/entegrasyonlar/pazaryeri.md §4, P2).
 */
class MarketplaceModuleService extends MedusaService({
  MarketplaceChannel,
  MarketplaceCategory,
  MarketplaceCategoryMap,
}) {
  /** The channel's catalogue state; nothing read yet reads as never refreshed. */
  @InjectManager()
  async channelState(
    channel: MarketplaceChannelName,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ChannelState> {
    const [row] = await this.listMarketplaceChannels({ channel }, { take: 1 }, sharedContext)
    return {
      catalog_refreshed_at: row?.catalog_refreshed_at ?? null,
      catalog_error: row?.catalog_error ?? null,
    }
  }

  /**
   * The whole tree as read now, in one transaction: new categories added,
   * renamed or moved ones changed (their cached attributes kept), ones
   * Trendyol no longer has removed. Their mappings stay; the panel shows
   * a mapping whose category is gone.
   */
  @InjectTransactionManager()
  async replaceCategories(
    channel: MarketplaceChannelName,
    rows: readonly CategoryRow[],
    at: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ count: number; removed: number }> {
    const manager = sharedContext.transactionManager as Executor
    for (let start = 0; start < rows.length; start += CHUNK) {
      const chunk = rows.slice(start, start + CHUNK)
      await manager.execute(
        `INSERT INTO marketplace_category
           (id, channel, remote_id, parent_remote_id, name, path, leaf, created_at, updated_at)
         VALUES ${chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}
         ON CONFLICT (channel, remote_id) WHERE deleted_at IS NULL DO UPDATE SET
           parent_remote_id = EXCLUDED.parent_remote_id, name = EXCLUDED.name,
           path = EXCLUDED.path, leaf = EXCLUDED.leaf, updated_at = EXCLUDED.updated_at`,
        chunk.flatMap((row) => [
          generateEntityId(undefined, "mpcat"),
          channel,
          row.remote_id,
          row.parent_remote_id,
          row.name,
          row.path,
          row.leaf,
          at,
          at,
        ])
      )
    }
    const removed = (await manager.execute(
      `DELETE FROM marketplace_category WHERE channel = ? AND updated_at < ? RETURNING id`,
      [channel, at]
    )) as unknown[]
    await this.writeChannel(manager, channel, at, null)
    return { count: rows.length, removed: removed.length }
  }

  /** A refresh that failed: the cache stays as it was, the panel shows why. */
  @InjectTransactionManager()
  async recordCatalogFailure(
    channel: MarketplaceChannelName,
    error: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await this.writeChannel(sharedContext.transactionManager as Executor, channel, null, error)
  }

  private async writeChannel(
    manager: Executor,
    channel: MarketplaceChannelName,
    at: Date | null,
    error: string | null
  ): Promise<void> {
    await manager.execute(
      `INSERT INTO marketplace_channel
         (id, channel, enabled, catalog_refreshed_at, catalog_error, created_at, updated_at)
       VALUES (?, ?, false, ?, ?, now(), now())
       ON CONFLICT (channel) WHERE deleted_at IS NULL DO UPDATE SET
         catalog_refreshed_at = COALESCE(EXCLUDED.catalog_refreshed_at,
                                         marketplace_channel.catalog_refreshed_at),
         catalog_error = EXCLUDED.catalog_error, updated_at = now()`,
      [generateEntityId(undefined, "mpch"), channel, at, error]
    )
  }

  /** Categories whose path holds every word, leaves first and by path; at most `limit`. */
  @InjectManager()
  async searchCategories(
    channel: MarketplaceChannelName,
    words: readonly string[],
    options: { leafOnly: boolean; limit: number },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<CachedCategory[]> {
    const manager = sharedContext.manager as Executor
    const where = words.map(() => "AND path ILIKE ?").join(" ")
    return (await manager.execute(
      `SELECT ${CATEGORY_FIELDS.join(", ")} FROM marketplace_category
        WHERE channel = ? AND deleted_at IS NULL ${options.leafOnly ? "AND leaf" : ""} ${where}
        ORDER BY leaf DESC, path LIMIT ?`,
      [channel, ...words.map(likeWord), options.limit]
    )) as CachedCategory[]
  }

  /** Cached categories by their marketplace ids. */
  @InjectManager()
  async categoriesByRemoteId(
    channel: MarketplaceChannelName,
    remoteIds: readonly number[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<Map<number, CachedCategory>> {
    if (remoteIds.length === 0) {
      return new Map()
    }
    const rows = await this.listMarketplaceCategories(
      { channel, remote_id: [...new Set(remoteIds)] },
      { select: [...CATEGORY_FIELDS] },
      sharedContext
    )
    return new Map(rows.map((row) => [row.remote_id, row as unknown as CachedCategory]))
  }

  /** A leaf's attributes as just read; false when the category is not cached. */
  @InjectTransactionManager()
  async storeAttributes(
    channel: MarketplaceChannelName,
    remoteId: number,
    attributes: CategoryAttribute[],
    at: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<boolean> {
    const manager = sharedContext.transactionManager as Executor
    const rows = (await manager.execute(
      `UPDATE marketplace_category SET attributes = ?::jsonb, attributes_fetched_at = ?,
              updated_at = now()
        WHERE channel = ? AND remote_id = ? AND deleted_at IS NULL RETURNING id`,
      [JSON.stringify(attributes), at, channel, remoteId]
    )) as unknown[]
    return rows.length > 0
  }

  /** The leaf categories mapped, so the weekly refresh reads their attributes again. */
  @InjectManager()
  async mappedRemoteIds(
    channel: MarketplaceChannelName,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<number[]> {
    const rows = await this.listMarketplaceCategoryMaps(
      { channel },
      { select: ["remote_category_id"] },
      sharedContext
    )
    return [...new Set(rows.map((row) => row.remote_category_id))]
  }

  @InjectManager()
  async listMaps(
    channel: MarketplaceChannelName,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<CategoryMapRow[]> {
    const rows = await this.listMarketplaceCategoryMaps(
      { channel },
      { select: [...MAP_FIELDS], order: { created_at: "ASC" } },
      sharedContext
    )
    return rows as unknown as CategoryMapRow[]
  }

  @InjectManager()
  async mapOf(
    channel: MarketplaceChannelName,
    categoryId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<CategoryMapRow | null> {
    const [row] = await this.listMarketplaceCategoryMaps(
      { channel, category_id: categoryId },
      { select: [...MAP_FIELDS], take: 1 },
      sharedContext
    )
    return (row as unknown as CategoryMapRow | undefined) ?? null
  }

  /** Writes our category's mapping, or removes it (`null`); the one before, to put back. */
  @InjectTransactionManager()
  async putMap(
    channel: MarketplaceChannelName,
    categoryId: string,
    next: Omit<CategoryMapRow, "category_id"> | null,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<CategoryMapRow | null> {
    const manager = sharedContext.transactionManager as Executor
    const [previous] = (await manager.execute(
      `DELETE FROM marketplace_category_map
        WHERE channel = ? AND category_id = ? AND deleted_at IS NULL
        RETURNING ${MAP_FIELDS.join(", ")}`,
      [channel, categoryId]
    )) as CategoryMapRow[]
    if (next) {
      await manager.execute(
        `INSERT INTO marketplace_category_map
           (id, channel, category_id, remote_category_id, attribute_map, brand_remote_id,
            created_at, updated_at)
         VALUES (?, ?, ?, ?, ?::jsonb, ?, now(), now())`,
        [
          generateEntityId(undefined, "mpmap"),
          channel,
          categoryId,
          next.remote_category_id,
          JSON.stringify(next.attribute_map),
          next.brand_remote_id,
        ]
      )
    }
    return previous ?? null
  }
}

export default MarketplaceModuleService
