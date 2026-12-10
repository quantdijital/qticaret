import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"
import { LegacyOrder } from "./models/legacy-order"
import { MigrationCutover } from "./models/migration-cutover"
import { MigrationFile } from "./models/migration-file"
import { MigrationItem } from "./models/migration-item"
import { MigrationRun } from "./models/migration-run"
import { MigrationUrl } from "./models/migration-url"
import { ErasedContact } from "./models/erased-contact"
import { stampsOf, upsertLegacyRows } from "./legacy-orders"
import type { Executor, KeptLegacyOrder, LegacyUpsertResult } from "./legacy-orders"
import { archivePage } from "./legacy-search"
import type { LegacyArchiveFilter, LegacyArchiveHit } from "./legacy-search"
import { legacyTotalsOf } from "./legacy-totals"
import { addUrlsWith } from "./urls"
import { talliesOf } from "./tallies"
import type {
  InventoryUrl,
  ItemStatus,
  ItemTallies,
  KeptFile,
  LegacyOrderInput,
  LegacyOrderStamp,
  LegacyWrite,
  RememberedItem,
  RunPhase,
} from "./types"

export type {
  InventoryUrl,
  ItemStatus,
  ItemTallies,
  KeptFile,
  LegacyOrderInput,
  LegacyOrderStamp,
  LegacyUpsertResult,
  LegacyWrite,
  RememberedItem,
  RunPhase,
}

// Records written in one statement at most
const CHUNK = 200

type CreateRows = Parameters<MigrationModuleService["createLegacyOrders"]>[0] & unknown[]
type UpdateRows = Parameters<MigrationModuleService["updateLegacyOrders"]>[0] & unknown[]

/** A shop's data moved from its old platform (F14, adr/0042 §3, §4). */
class MigrationModuleService extends MedusaService({
  MigrationRun,
  MigrationItem,
  LegacyOrder,
  MigrationUrl,
  MigrationCutover,
  MigrationFile,
  ErasedContact,
}) {
  /** What a source's records became here, by their keys: the ones a run met before. */
  async targetsOf(source: string, kind: string, keys: readonly string[]) {
    const found = new Map<string, { target_id: string | null; status: ItemStatus }>()
    for (let start = 0; start < keys.length; start += CHUNK) {
      const rows = await this.listMigrationItems(
        { source, kind, source_key: keys.slice(start, start + CHUNK) },
        { select: ["source_key", "target_id", "status"], take: CHUNK }
      )
      for (const row of rows) {
        found.set(row.source_key, { target_id: row.target_id, status: row.status })
      }
    }
    return found
  }

  /**
   * Keeps what each source record became; met again, its line is brought
   * up to date, never added twice (adr/0042 §3, KK2).
   */
  @InjectTransactionManager()
  async remember(
    source: string,
    kind: string,
    items: readonly RememberedItem[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    const manager = sharedContext.transactionManager as Executor
    // One statement may not touch a row twice: a key met twice keeps its last line
    const lines = [...new Map(items.map((item) => [item.source_key, item])).values()]
    for (let start = 0; start < lines.length; start += CHUNK) {
      const chunk = lines.slice(start, start + CHUNK)
      await manager.execute(
        `INSERT INTO migration_item
           (id, source, kind, source_key, target_id, status, error_code, old_url, created_at, updated_at)
         VALUES ${chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, now(), now())").join(", ")}
         ON CONFLICT (source, kind, source_key) WHERE deleted_at IS NULL DO UPDATE
           SET target_id = COALESCE(EXCLUDED.target_id, migration_item.target_id),
               status = EXCLUDED.status,
               error_code = EXCLUDED.error_code,
               old_url = COALESCE(EXCLUDED.old_url, migration_item.old_url),
               updated_at = now()`,
        chunk.flatMap((item) => [
          generateEntityId(undefined, "mitem"),
          source,
          kind,
          item.source_key,
          item.target_id,
          item.status,
          item.error_code ?? null,
          item.old_url ?? null,
        ])
      )
    }
  }

  /**
   * Keeps which media asset each old file became (adr/0059); a path met
   * again takes the later run's asset. How many were new.
   */
  @InjectTransactionManager()
  async keepFiles(
    source: string,
    files: readonly KeptFile[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<number> {
    const manager = sharedContext.transactionManager as Executor
    // One statement may not touch a row twice: a path met twice keeps its last asset
    const lines = [...new Map(files.map((file) => [file.path, file])).values()]
    let added = 0
    for (let start = 0; start < lines.length; start += CHUNK) {
      const chunk = lines.slice(start, start + CHUNK)
      const rows = (await manager.execute(
        `INSERT INTO migration_file (id, source, path, stem, media_id, created_at, updated_at)
         VALUES ${chunk.map(() => "(?, ?, ?, ?, ?, now(), now())").join(", ")}
         ON CONFLICT (path) WHERE deleted_at IS NULL DO UPDATE
           SET source = EXCLUDED.source, stem = EXCLUDED.stem, media_id = EXCLUDED.media_id,
               updated_at = now()
         RETURNING (xmax = 0) AS inserted`,
        chunk.flatMap((file) => [
          generateEntityId(undefined, "mfile"),
          source,
          file.path,
          file.stem,
          file.media_id,
        ])
      )) as { inserted: boolean }[]
      added += rows.filter((row) => row.inserted).length
    }
    return added
  }

  /** Adds old addresses to the inventory (F14.7; `addUrlsWith`). */
  @InjectTransactionManager()
  async addUrls(
    urls: readonly InventoryUrl[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await addUrlsWith(sharedContext.transactionManager as Executor, urls)
  }

  /**
   * Queues every moved customer not queued before for the invitation to
   * open their account (F14.5); how many joined the queue. A guest buyer
   * (`guest:` key, an account-less customer made from their orders) is
   * never invited: they never opened an account on the old site either.
   */
  @InjectTransactionManager()
  async queueInvites(@MedusaContext() sharedContext: Context = {}): Promise<number> {
    const manager = sharedContext.transactionManager as Executor
    const rows = (await manager.execute(
      `UPDATE migration_item SET invite_queued_at = now(), updated_at = now()
       WHERE kind = 'customer' AND status = 'done' AND target_id IS NOT NULL
         AND source_key NOT LIKE 'guest:%'
         AND invite_queued_at IS NULL AND deleted_at IS NULL
       RETURNING id`,
      []
    )) as unknown[]
    return rows.length
  }

  /** Adds a kind's counts to the run's, as the run goes. */
  async count(runId: string, kind: string, delta: Readonly<Record<string, number>>) {
    const run = await this.retrieveMigrationRun(runId, { select: ["counts"] })
    const counts = run.counts as Record<string, Record<string, number>>
    const own = { ...(counts[kind] ?? {}) }
    for (const [key, value] of Object.entries(delta)) {
      own[key] = (own[key] ?? 0) + value
    }
    await this.updateMigrationRuns({ id: runId, counts: { ...counts, [kind]: own } })
  }

  /** The run's live step, beside its counts (`_phase`); written whole, read by the panel. */
  @InjectTransactionManager()
  async setPhase(
    runId: string,
    phase: RunPhase,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await (sharedContext.transactionManager as Executor).execute(
      `UPDATE migration_run
       SET counts = jsonb_set(COALESCE(counts, '{}'::jsonb), '{_phase}', ?::jsonb), updated_at = now()
       WHERE id = ?`,
      [JSON.stringify(phase), runId]
    )
  }

  /**
   * Where a paged source's run has read to (`_cursor`, beside its counts):
   * the next run resumes from it, or reads only what changed since.
   */
  @InjectTransactionManager()
  async keepCursor(
    runId: string,
    cursor: Record<string, unknown>,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await (sharedContext.transactionManager as Executor).execute(
      `UPDATE migration_run
       SET counts = jsonb_set(COALESCE(counts, '{}'::jsonb), '{_cursor}', ?::jsonb), updated_at = now()
       WHERE id = ?`,
      [JSON.stringify(cursor), runId]
    )
  }

  /** What moved, counted (adr/0042 Ek 2026-11-27): the migration page's overview. */
  @InjectManager()
  async tallies(@MedusaContext() sharedContext: Context = {}): Promise<ItemTallies> {
    return talliesOf(sharedContext.manager as Executor)
  }

  /**
   * A source's kept orders, by their keys: when the source last changed
   * each, and whether its customer was erased here.
   */
  @InjectManager()
  async legacyOrderStamps(
    source: string,
    keys: readonly string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<Map<string, KeptLegacyOrder>> {
    return stampsOf(sharedContext.manager as Executor, source, keys, false)
  }

  /** Old-platform sales by customer (`legacyTotalsOf`); null ids: every customer's. */
  @InjectManager()
  async legacyTotalsByCustomer(ids: readonly string[] | null, @MedusaContext() ctx: Context = {}) {
    return legacyTotalsOf(ctx.manager as Executor, ids)
  }

  /** The whole archive's page (`archivePage`); a transaction bounds its `SET LOCAL` time limit. */
  @InjectTransactionManager()
  async legacyArchivePage(
    filter: LegacyArchiveFilter,
    page: { limit: number; offset: number },
    @MedusaContext() ctx: Context = {}
  ): Promise<{ hits: LegacyArchiveHit[]; count: number }> {
    return archivePage(ctx.transactionManager as Executor, filter, page)
  }

  /**
   * Orders from the old platform (adr/0042 §4), `upsertLegacyRows`: one
   * not kept yet is added; a kept one is brought up to date only from a
   * newer source change, never when its customer was erased here; a
   * malformed one is refused by itself (`refused`, codes only). A source
   * without change times only adds, as before.
   */
  @InjectTransactionManager()
  async upsertLegacyOrders(
    source: string,
    orders: readonly LegacyOrderInput[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<LegacyUpsertResult> {
    return upsertLegacyRows(
      sharedContext.transactionManager as Executor,
      // Amounts go as checked text, kept exact: the bigNumber takes a string at run time,
      // though the generated input type names only number
      {
        create: (rows) => this.createLegacyOrders(rows as unknown as CreateRows, sharedContext),
        update: (rows) => this.updateLegacyOrders(rows as unknown as UpdateRows, sharedContext),
      },
      source,
      orders
    )
  }

  /** Keeps the digests of an erased person's e-mails (`erasedEmailKeyOf`); one kept stays one. */
  @InjectTransactionManager()
  async rememberErased(
    digests: readonly string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    const unique = [...new Set(digests)]
    for (let start = 0; start < unique.length; start += CHUNK) {
      const chunk = unique.slice(start, start + CHUNK)
      await (sharedContext.transactionManager as Executor).execute(
        `INSERT INTO migration_erased_contact (id, digest, created_at, updated_at)
         VALUES ${chunk.map(() => "(?, ?, now(), now())").join(", ")}
         ON CONFLICT (digest) WHERE deleted_at IS NULL DO NOTHING`,
        chunk.flatMap((digest) => [generateEntityId(undefined, "merc"), digest])
      )
    }
  }

  /** Which of these e-mail digests belong to a person erased here. */
  async erasedAmong(digests: readonly string[]): Promise<Set<string>> {
    const found = new Set<string>()
    for (let start = 0; start < digests.length; start += CHUNK) {
      const rows = await this.listErasedContacts(
        { digest: digests.slice(start, start + CHUNK) },
        { select: ["digest"], take: null }
      )
      for (const row of rows) {
        found.add(row.digest)
      }
    }
    return found
  }
}

export default MigrationModuleService
