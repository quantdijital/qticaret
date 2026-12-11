import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"
import { CpStaffDirectory } from "./models/cp-staff-directory"

interface Executor {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

const rowsOf = async <T>(db: Executor, sql: string, params: unknown[]): Promise<T[]> =>
  (await db.execute(sql, params)) as T[]

const reader = (context: Context) => context.manager as Executor
const writer = (context: Context) => context.transactionManager as Executor

/** A shop's set as it stood: its hashes and the report's time (ISO). */
export interface DirectorySet {
  email_hashes: string[]
  reported_at: string
}

export type ReplaceResult =
  | {
      replaced: true
      previous: DirectorySet | null
      added: number
      removed: number
      /** Of the added, how many another shop's set already names (adr/0094 Ek 2026-12-11b §2). */
      shared: number
    }
  | { replaced: false }

/** Of these hashes, how many another shop's set names. */
async function sharedElsewhere(db: Executor, tenantId: string, hashes: string[]): Promise<number> {
  if (hashes.length === 0) {
    return 0
  }
  const rows = await rowsOf<{ shared: number | string }>(
    db,
    `SELECT count(DISTINCT email_hash) AS shared FROM cp_staff_directory
      WHERE email_hash IN (${hashes.map(() => "?").join(", ")})
        AND tenant_id <> ? AND deleted_at IS NULL`,
    [...hashes, tenantId]
  )
  return Number(rows[0]?.shared ?? 0)
}

/** One shop's writes, one at a time (released with the transaction). */
const lockTenant = (db: Executor, tenantId: string) =>
  db.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [`cp_staff_directory:${tenantId}`])

const INSERT_CHUNK = 250

async function insertSet(db: Executor, tenantId: string, set: DirectorySet): Promise<void> {
  const hashes = [...new Set(set.email_hashes)]
  const at = new Date(set.reported_at)
  for (let start = 0; start < hashes.length; start += INSERT_CHUNK) {
    const chunk = hashes.slice(start, start + INSERT_CHUNK)
    await db.execute(
      `INSERT INTO cp_staff_directory (id, tenant_id, email_hash, reported_at, created_at, updated_at)
       VALUES ${chunk.map(() => "(?, ?, ?, ?, now(), now())").join(", ")}`,
      chunk.flatMap((hash) => [generateEntityId(undefined, "cpsd"), tenantId, hash, at])
    )
  }
}

async function readSet(db: Executor, tenantId: string): Promise<DirectorySet | null> {
  const rows = await rowsOf<{ email_hash: string; reported_at: Date | string }>(
    db,
    `SELECT email_hash, reported_at FROM cp_staff_directory
      WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId]
  )
  if (rows.length === 0) {
    return null
  }
  const latest = Math.max(...rows.map((row) => new Date(row.reported_at).getTime()))
  return {
    email_hashes: rows.map((row) => row.email_hash),
    reported_at: new Date(latest).toISOString(),
  }
}

/**
 * The shops' staff directory (adr/0094 Ek 2026-12-11 §5): each shop's
 * staff e-mails as keyed hashes, replaced whole with each signed report.
 * Nothing here can tell an address back: the hash's key is the control
 * plane's (`CP_HASH_KEY`), never stored.
 */
class StaffDirectoryModuleService extends MedusaService({ CpStaffDirectory }) {
  /**
   * The shop's set replaced with this one, unless the set held is from a
   * later report (`replaced: false`: an older report arrived late). The set
   * before comes back for the undo; `added`/`removed`: how many changed.
   */
  @InjectTransactionManager()
  async replaceSet(
    tenantId: string,
    set: DirectorySet,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ReplaceResult> {
    const db = writer(sharedContext)
    await lockTenant(db, tenantId)
    const previous = await readSet(db, tenantId)
    if (
      previous &&
      new Date(previous.reported_at).getTime() > new Date(set.reported_at).getTime()
    ) {
      return { replaced: false }
    }
    const before = new Set(previous?.email_hashes ?? [])
    const after = new Set(set.email_hashes)
    await db.execute(`DELETE FROM cp_staff_directory WHERE tenant_id = ?`, [tenantId])
    await insertSet(db, tenantId, set)
    const added = [...after].filter((hash) => !before.has(hash))
    return {
      replaced: true,
      previous,
      added: added.length,
      removed: [...before].filter((hash) => !after.has(hash)).length,
      shared: await sharedElsewhere(db, tenantId, added),
    }
  }

  /** Undo: the shop's set as it was (none: no rows). */
  @InjectTransactionManager()
  async restoreSet(
    tenantId: string,
    previous: DirectorySet | null,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    const db = writer(sharedContext)
    await lockTenant(db, tenantId)
    await db.execute(`DELETE FROM cp_staff_directory WHERE tenant_id = ?`, [tenantId])
    if (previous) {
      await insertSet(db, tenantId, previous)
    }
  }

  /** The shops whose last report named this hash (any status: the caller filters). */
  @InjectManager()
  async tenantIdsFor(
    emailHash: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<string[]> {
    const rows = await rowsOf<{ tenant_id: string }>(
      reader(sharedContext),
      `SELECT DISTINCT tenant_id FROM cp_staff_directory
        WHERE email_hash = ? AND deleted_at IS NULL ORDER BY tenant_id LIMIT 100`,
      [emailHash]
    )
    return rows.map((row) => row.tenant_id)
  }

  /**
   * Retention (KVKK §5): the rows of these shops (closed, being removed)
   * and every row whose shop has not reported since `staleBefore`. How many went.
   */
  @InjectTransactionManager()
  async dropRetired(
    tenantIds: string[],
    staleBefore: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<number> {
    const db = writer(sharedContext)
    const byShop =
      tenantIds.length === 0 ? "" : ` OR tenant_id IN (${tenantIds.map(() => "?").join(", ")})`
    const rows = await rowsOf<{ id: string }>(
      db,
      `DELETE FROM cp_staff_directory WHERE reported_at < ?${byShop} RETURNING id`,
      [staleBefore, ...tenantIds]
    )
    return rows.length
  }
}

export default StaffDirectoryModuleService
