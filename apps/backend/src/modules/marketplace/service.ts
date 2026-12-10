import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
} from "@medusajs/framework/utils"
import type { CategoryRow, RemoteAttribute } from "../../lib/marketplaces/types"
import { MarketplaceCategory } from "./models/marketplace-category"
import { MarketplaceBrandMap } from "./models/marketplace-brand-map"
import { MarketplaceCategoryMap } from "./models/marketplace-category-map"
import { MarketplaceChannel } from "./models/marketplace-channel"
import { MarketplaceClaim } from "./models/marketplace-claim"
import { MarketplaceImportItem, MarketplaceImportRun } from "./models/marketplace-import"
import { MarketplaceIssue } from "./models/marketplace-issue"
import { MarketplaceListing } from "./models/marketplace-listing"
import {
  MarketplaceOrder,
  MarketplaceOrderLine,
  MarketplacePackage,
} from "./models/marketplace-order"
import { MarketplacePriceHistory } from "./models/marketplace-price-history"
import { MarketplaceQuestion } from "./models/marketplace-question"
import { MarketplaceSettlement } from "./models/marketplace-settlement"
import { MarketplaceSyncRun } from "./models/marketplace-sync-run"
import * as core from "./sql-core"
import { moveClaim, requestPackageCancel } from "./sql-claims"
import { releaseStockBatch } from "./sql-listings"
import { claimImportItem, importCounts, importItemsWithWarning } from "./sql-imports"
import type { ClaimedItem, ImportCountsRow } from "./sql-imports"
import { claimOrderImport, noteOrderAttempt, ordersToRetry } from "./sql-orders"
import type { ClaimedOrder, RetryRow } from "./sql-orders"
import type { ChannelGate, IssueInput, RecordedIssue } from "./sql-core"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import {
  MAP_FIELDS,
  MARKET,
  countCategories,
  isSuspiciousShrink,
  pendingCount,
  removeCategoriesBefore,
  upsertCategories,
  writeChannel,
  writeMap,
} from "./sql"
import type { CategoryMapRow, Executor } from "./sql"

export type { CategoryMapRow }

export interface CachedCategory {
  remote_id: string
  parent_remote_id: string | null
  name: string
  path: string
  leaf: boolean
  attributes: RemoteAttribute[] | null
  attributes_fetched_at: Date | null
}

export interface ChannelState {
  catalog_refreshed_at: Date | null
  catalog_error: string | null
}

const CATEGORY_FIELDS = [
  "remote_id",
  "parent_remote_id",
  "name",
  "path",
  "leaf",
  "attributes",
  "attributes_fetched_at",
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
  MarketplaceIssue,
  MarketplaceListing,
  MarketplaceBrandMap,
  MarketplaceSyncRun,
  MarketplacePriceHistory,
  MarketplaceOrder,
  MarketplacePackage,
  MarketplaceOrderLine,
  MarketplaceClaim,
  MarketplaceQuestion,
  MarketplaceSettlement,
  MarketplaceImportRun,
  MarketplaceImportItem,
}) {
  /** The channel's catalogue state; nothing read yet reads as never refreshed. */
  @InjectManager()
  async channelState(
    channel: MarketplaceChannelName,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ChannelState> {
    const [row] = await this.listMarketplaceChannels(
      { channel, market: MARKET },
      { take: 1 },
      sharedContext
    )
    return {
      catalog_refreshed_at: row?.catalog_refreshed_at ?? null,
      catalog_error: row?.catalog_error ?? null,
    }
  }

  /**
   * The whole tree as read now, in one transaction: new categories added,
   * renamed or moved ones changed (their cached attributes kept), ones
   * the marketplace no longer has removed. Their mappings stay; the panel shows
   * a mapping whose category is gone. A tree under half the cached one
   * removes nothing and is kept as `suspicious_shrink` (review D1), its size
   * held; the same size read again next time is the real tree, applied.
   */
  @InjectTransactionManager()
  async replaceCategories(
    channel: MarketplaceChannelName,
    rows: readonly CategoryRow[],
    at: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ count: number; removed: number; suspicious: boolean }> {
    const manager = sharedContext.transactionManager as Executor
    const held = await pendingCount(manager, channel)
    const previous = await countCategories(manager, channel)
    await upsertCategories(manager, channel, rows, at)
    if (isSuspiciousShrink(previous, rows.length) && held !== rows.length) {
      await writeChannel(manager, channel, {
        at: null,
        error: "suspicious_shrink",
        pending: rows.length,
      })
      return { count: rows.length, removed: 0, suspicious: true }
    }
    const removed = await removeCategoriesBefore(manager, channel, at)
    await writeChannel(manager, channel, { at, error: null, pending: null })
    return { count: rows.length, removed, suspicious: false }
  }

  /** A refresh that failed: the cache stays as it was, the panel shows why. */
  @InjectTransactionManager()
  async recordCatalogFailure(
    channel: MarketplaceChannelName,
    error: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await writeChannel(sharedContext.transactionManager as Executor, channel, { at: null, error })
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
        WHERE channel = ? AND market = ? AND deleted_at IS NULL ${options.leafOnly ? "AND leaf" : ""} ${where}
        ORDER BY leaf DESC, path LIMIT ?`,
      [channel, MARKET, ...words.map(likeWord), options.limit]
    )) as CachedCategory[]
  }

  /** Cached categories by their marketplace ids. */
  @InjectManager()
  async categoriesByRemoteId(
    channel: MarketplaceChannelName,
    remoteIds: readonly string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<Map<string, CachedCategory>> {
    if (remoteIds.length === 0) {
      return new Map()
    }
    const rows = await this.listMarketplaceCategories(
      { channel, market: MARKET, remote_id: [...new Set(remoteIds)] },
      { select: [...CATEGORY_FIELDS] },
      sharedContext
    )
    return new Map(rows.map((row) => [row.remote_id, row as unknown as CachedCategory]))
  }

  /** A leaf's attributes as just read; false when the category is not cached. */
  @InjectTransactionManager()
  async storeAttributes(
    channel: MarketplaceChannelName,
    remoteId: string,
    attributes: RemoteAttribute[],
    at: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<boolean> {
    const manager = sharedContext.transactionManager as Executor
    const rows = (await manager.execute(
      `UPDATE marketplace_category SET attributes = ?::jsonb, attributes_fetched_at = ?,
              updated_at = now()
        WHERE channel = ? AND market = ? AND remote_id = ? AND deleted_at IS NULL RETURNING id`,
      [JSON.stringify(attributes), at, channel, MARKET, remoteId]
    )) as unknown[]
    return rows.length > 0
  }

  /** The leaf categories mapped, so the weekly refresh reads their attributes again. */
  @InjectManager()
  async mappedRemoteIds(
    channel: MarketplaceChannelName,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<string[]> {
    const rows = await this.listMarketplaceCategoryMaps(
      { channel, market: MARKET },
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
      { channel, market: MARKET },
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
      { channel, market: MARKET, category_id: categoryId },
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
    return writeMap(sharedContext.transactionManager as Executor, channel, categoryId, next)
  }

  // The shared core (standard §3, §4): SQL in sql-core.ts, each in one transaction

  @InjectManager()
  async gate(channel: string, market: string = MARKET, @MedusaContext() ctx: Context = {}) {
    return core.readGate(ctx.manager as Executor, channel, market)
  }

  /** Binds the channel to `instance`; the one before (a compensation puts it back). */
  @InjectTransactionManager()
  async bindInstance(
    channel: string,
    instance: string | null,
    market: string = MARKET,
    @MedusaContext() ctx: Context = {}
  ): Promise<string | null> {
    return core.bindInstance(ctx.transactionManager as Executor, channel, market, instance)
  }

  @InjectTransactionManager()
  async noteAuthFailure(channel: string, at: Date, @MedusaContext() ctx: Context = {}) {
    return core.noteAuthFailure(ctx.transactionManager as Executor, channel, MARKET, at)
  }

  @InjectTransactionManager()
  async noteAuthSuccess(channel: string, @MedusaContext() ctx: Context = {}): Promise<boolean> {
    return core.noteAuthSuccess(ctx.transactionManager as Executor, channel, MARKET)
  }

  @InjectTransactionManager()
  async noteAuthCheck(channel: string, at: Date, @MedusaContext() ctx: Context = {}) {
    await core.noteAuthCheck(ctx.transactionManager as Executor, channel, MARKET, at)
  }

  @InjectTransactionManager()
  async recordIssues(
    channel: string,
    items: readonly IssueInput[],
    at: Date,
    @MedusaContext() ctx: Context = {}
  ): Promise<RecordedIssue[]> {
    return core.upsertIssues(ctx.transactionManager as Executor, channel, MARKET, items, at)
  }

  @InjectTransactionManager()
  async resolveIssues(
    channel: string,
    subject: Parameters<typeof core.resolveIssues>[3],
    at: Date,
    @MedusaContext() ctx: Context = {}
  ): Promise<number> {
    return core.resolveIssues(ctx.transactionManager as Executor, channel, MARKET, subject, at)
  }

  @InjectTransactionManager()
  async noteSync(
    run: { channel: string; kind: string; interval_minutes: number },
    outcome: Parameters<typeof core.noteSync>[2],
    at: Date,
    @MedusaContext() ctx: Context = {}
  ): Promise<void> {
    await core.noteSync(ctx.transactionManager as Executor, { ...run, market: MARKET }, outcome, at)
  }

  /** The product import's next item, claimed for one job (adr/0092 Ek 2026-12-03); null when none. */
  @InjectTransactionManager()
  async claimImportItem(
    runId: string,
    staleBefore: Date,
    @MedusaContext() ctx: Context = {}
  ): Promise<ClaimedItem | null> {
    return claimImportItem(ctx.transactionManager as Executor, runId, staleBefore)
  }

  /** A product import run's counts, from its items. */
  @InjectManager()
  async importCounts(runId: string, @MedusaContext() ctx: Context = {}): Promise<ImportCountsRow> {
    return importCounts(ctx.manager as Executor, runId)
  }

  /** A run's items with a warning, by id (the items list's filter). */
  @InjectManager()
  async importItemsWithWarning(
    runId: string,
    warning: string,
    cap: number,
    @MedusaContext() ctx: Context = {}
  ): Promise<string[]> {
    return importItemsWithWarning(ctx.manager as Executor, runId, warning, cap)
  }

  /** One run's claim on an order row's import (`importing`): the row now, null when not ours. */
  @InjectTransactionManager()
  async claimOrderImport(
    id: string,
    staleBefore: Date,
    @MedusaContext() ctx: Context = {}
  ): Promise<ClaimedOrder | null> {
    return claimOrderImport(ctx.transactionManager as Executor, id, staleBefore)
  }

  /** An attempt that came to nothing, counted with its wait; the count after it. */
  @InjectTransactionManager()
  async noteOrderAttempt(
    id: string,
    failed: boolean,
    @MedusaContext() ctx: Context = {}
  ): Promise<number> {
    return noteOrderAttempt(ctx.transactionManager as Executor, id, failed)
  }

  /** The orders a run reads again (unmatched, failed with attempts left, a dead import). */
  @InjectManager()
  async ordersToRetry(
    channel: MarketplaceChannelName,
    options: { staleBefore: Date; maxAttempts: number; take: number },
    @MedusaContext() ctx: Context = {}
  ): Promise<RetryRow[]> {
    return ordersToRetry(ctx.manager as Executor, channel, options)
  }

  /** T-P8: a claim moved only from `from`; null when another move came first. */
  @InjectTransactionManager()
  async moveClaim(
    id: string,
    from: readonly string[],
    changes: Readonly<Record<string, unknown>>,
    @MedusaContext() ctx: Context = {}
  ): Promise<{ id: string } | null> {
    return moveClaim(ctx.transactionManager as Executor, id, from, changes)
  }

  /** T-P8: the shop's cancel set on a package with none waiting; null when one waits. */
  @InjectTransactionManager()
  async requestPackageCancel(
    id: string,
    request: Readonly<Record<string, unknown>>,
    @MedusaContext() ctx: Context = {}
  ): Promise<{ id: string } | null> {
    return requestPackageCancel(ctx.transactionManager as Executor, id, request)
  }

  /**
   * T-P4: a batch's lines settled, only those still in `ref` (a line a newer
   * batch took is left alone); the ids settled. One transaction.
   */
  @InjectTransactionManager()
  async settleStockBatch(
    ref: string,
    updates: readonly ({ id: string } & Record<string, unknown>)[],
    @MedusaContext() ctx: Context = {}
  ): Promise<string[]> {
    const taken = new Set(
      await releaseStockBatch(
        ctx.transactionManager as Executor,
        ref,
        updates.map((update) => update.id)
      )
    )
    const settled = updates.filter((update) => taken.has(update.id))
    if (settled.length > 0) {
      await this.updateMarketplaceListings(settled, ctx)
    }
    return [...taken]
  }
}

export type { ChannelGate }

export default MarketplaceModuleService
