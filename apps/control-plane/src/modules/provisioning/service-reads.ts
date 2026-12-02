import type { Context } from "@medusajs/framework/types"
import { InjectManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import { ProvisioningRun } from "./models/provisioning-run"
import { ProvisioningStep } from "./models/provisioning-step"
import { ProvisioningShopImage } from "./models/shop-image"

interface Reader {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

/**
 * A shop's latest backup as its runs recorded it (audit 3.2): the last
 * `backup` step that ended, of a backup run or an upgrade. A success
 * carries the manifest's summary; a failure its code. Nothing else of
 * the manifest is kept here (the backup's folder holds it).
 */
export interface BackupSeen {
  tenant_id: string
  status: "succeeded" | "failed"
  /** When the backup was taken (the manifest's time); a failure: when it failed. */
  at: Date
  bytes: number | null
  files: boolean | null
  error_code: string | null
  run_id: string
}

/** A run as the fleet's operations view reads it (no output, no port). */
export interface FleetRun {
  id: string
  tenant_id: string
  kind: string
  status: "running" | "succeeded" | "failed"
  requested_by: string | null
  error_code: string | null
  started_at: Date
  finished_at: Date | null
  heartbeat_at: Date
}

export interface FleetStep {
  run_id: string
  name: string
  position: number
  status: string
  error_code: string | null
  started_at: Date | null
  finished_at: Date | null
}

export interface FleetRuns {
  running: FleetRun[]
  failed: FleetRun[]
  counts: { running: number; failed: number }
  steps: FleetStep[]
}

const placeholders = (values: readonly unknown[]) => values.map(() => "?").join(", ")
// Shops per statement when a list of them is looked up
const CHUNK = 1_000

/** The provisioning module's reads across runs (the run's own reads are the service's). */
export class ProvisioningReads extends MedusaService({
  ProvisioningRun,
  ProvisioningStep,
  ProvisioningShopImage,
}) {
  /** Whether an earlier run mailed the shop's owner invitation (a setup run again sends none). */
  @InjectManager()
  async ownerInvited(
    tenantId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<boolean> {
    const rows = (await (sharedContext.manager as Reader).execute(
      `SELECT 1 FROM provisioning_step s JOIN provisioning_run r ON r.id = s.run_id
        WHERE r.tenant_id = ? AND s.name IN ('owner_invite', 'resend_invite')
          AND s.status = 'succeeded' AND s.output ->> 'mailed' = 'true'
          AND s.deleted_at IS NULL AND r.deleted_at IS NULL
        LIMIT 1`,
      [tenantId]
    )) as unknown[]
    return rows.length > 0
  }

  /**
   * The fleet's runs for the operations view (stage one of the control
   * plane's redesign): every run under way (at most `limit`, oldest
   * first), the runs that failed since `failedSince` (newest first, at
   * most `limit`), how many of each, and the steps of the listed runs.
   */
  @InjectManager()
  async fleetRuns(
    input: { failedSince: Date; limit: number },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<FleetRuns> {
    const reader = sharedContext.manager as Reader
    const fields = `id, tenant_id, kind, status, requested_by, error_code, started_at,
      finished_at, heartbeat_at`
    const running = (await reader.execute(
      `SELECT ${fields} FROM provisioning_run WHERE status = 'running' AND deleted_at IS NULL
        ORDER BY started_at ASC, id ASC LIMIT ?`,
      [input.limit]
    )) as FleetRun[]
    const failed = (await reader.execute(
      `SELECT ${fields} FROM provisioning_run
        WHERE status = 'failed' AND finished_at >= ? AND deleted_at IS NULL
        ORDER BY finished_at DESC, id DESC LIMIT ?`,
      [input.failedSince, input.limit]
    )) as FleetRun[]
    const [counts] = (await reader.execute(
      `SELECT count(*) FILTER (WHERE status = 'running')::int AS running,
              count(*) FILTER (WHERE status = 'failed' AND finished_at >= ?)::int AS failed
         FROM provisioning_run WHERE deleted_at IS NULL`,
      [input.failedSince]
    )) as { running: number; failed: number }[]
    const ids = [...running, ...failed].map((run) => run.id)
    const steps = ids.length
      ? ((await reader.execute(
          `SELECT run_id, name, position, status, error_code, started_at, finished_at
             FROM provisioning_step WHERE run_id IN (${placeholders(ids)}) AND deleted_at IS NULL
            ORDER BY run_id, position`,
          ids
        )) as FleetStep[])
      : []
    return {
      running,
      failed,
      counts: { running: counts?.running ?? 0, failed: counts?.failed ?? 0 },
      steps,
    }
  }

  /** Runs that ended since a moment, per Istanbul day: how many went, how many failed. */
  @InjectManager()
  async runTally(
    since: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ day: string; succeeded: number; failed: number }[]> {
    const rows = (await (sharedContext.manager as Reader).execute(
      `SELECT to_char(finished_at AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS day,
              count(*) FILTER (WHERE status = 'succeeded')::int AS succeeded,
              count(*) FILTER (WHERE status = 'failed')::int AS failed
         FROM provisioning_run
        WHERE finished_at >= ? AND status <> 'running' AND deleted_at IS NULL
        GROUP BY 1 ORDER BY 1`,
      [since]
    )) as { day: string; succeeded: number; failed: number }[]
    return rows
  }

  /**
   * These shops' runs under way, each with the step it is on (null between two
   * steps). One statement: for a list's page (at most 100 shops), not the fleet.
   */
  @InjectManager()
  async runningOf(
    tenantIds: readonly string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<Map<string, { run_id: string; kind: string; step: string | null; started_at: Date }>> {
    if (tenantIds.length === 0) {
      return new Map()
    }
    const rows = (await (sharedContext.manager as Reader).execute(
      `SELECT r.id AS run_id, r.tenant_id, r.kind, r.started_at,
              (SELECT s.name FROM provisioning_step s
                WHERE s.run_id = r.id AND s.status = 'running' AND s.deleted_at IS NULL
                ORDER BY s.position LIMIT 1) AS step
         FROM provisioning_run r
        WHERE r.status = 'running' AND r.deleted_at IS NULL
          AND r.tenant_id IN (${placeholders(tenantIds)})`,
      [...tenantIds]
    )) as {
      run_id: string
      tenant_id: string
      kind: string
      step: string | null
      started_at: Date
    }[]
    return new Map(rows.map(({ tenant_id, ...row }) => [tenant_id, row]))
  }

  /** The shops with a run under way (the shops list's "İşlem sürüyor" view). */
  @InjectManager()
  async runningTenants(@MedusaContext() sharedContext: Context = {}): Promise<Set<string>> {
    const rows = (await (sharedContext.manager as Reader).execute(
      `SELECT DISTINCT tenant_id FROM provisioning_run WHERE status = 'running' AND deleted_at IS NULL`,
      []
    )) as { tenant_id: string }[]
    return new Set(rows.map((row) => row.tenant_id))
  }

  /** These shops' latest backups (audit 3.2); a shop never backed up is absent. */
  @InjectManager()
  async latestBackups(
    tenantIds: readonly string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<Map<string, BackupSeen>> {
    const out = new Map<string, BackupSeen>()
    for (let at = 0; at < tenantIds.length; at += CHUNK) {
      const ids = tenantIds.slice(at, at + CHUNK)
      const rows = (await (sharedContext.manager as Reader).execute(
        `SELECT DISTINCT ON (r.tenant_id) r.tenant_id, r.id AS run_id, s.status, s.error_code,
                s.finished_at, s.output ->> 'taken_at' AS taken_at,
                s.output ->> 'bytes' AS bytes, s.output ->> 'files' AS files
           FROM provisioning_step s JOIN provisioning_run r ON r.id = s.run_id
          WHERE r.tenant_id IN (${placeholders(ids)}) AND s.name = 'backup'
            AND s.status IN ('succeeded', 'failed') AND s.finished_at IS NOT NULL
            AND s.deleted_at IS NULL AND r.deleted_at IS NULL
          ORDER BY r.tenant_id, s.finished_at DESC`,
        [...ids]
      )) as {
        tenant_id: string
        run_id: string
        status: "succeeded" | "failed"
        error_code: string | null
        finished_at: Date
        taken_at: string | null
        bytes: string | null
        files: string | null
      }[]
      for (const row of rows) {
        const ok = row.status === "succeeded"
        out.set(row.tenant_id, {
          tenant_id: row.tenant_id,
          status: row.status,
          at: ok && row.taken_at ? new Date(row.taken_at) : new Date(row.finished_at),
          bytes: ok && row.bytes !== null ? Number(row.bytes) : null,
          files: ok && row.files !== null ? row.files === "true" : null,
          error_code: ok ? null : row.error_code,
          run_id: row.run_id,
        })
      }
    }
    return out
  }
}
