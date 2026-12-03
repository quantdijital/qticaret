import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { ConflictError, ValidationError } from "../../../lib/errors"
import { errorSummary, logger } from "../../../lib/logging"
import { ACTIVE_RUN_STATUSES, scanIsStale } from "../../../lib/marketplaces/import/types"
import type { ImportOptions, ImportRunStatus } from "../../../lib/marketplaces/import/types"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { productAllowance } from "../../../lib/plan-limits"
import { enqueueAsyncJobWorkflow } from "../../async-job/enqueue-async-job"
import { marketplaceOf } from "../listings-context"
import { underChannelLock } from "../locks"
import { closeImportIssues } from "./report"
import { RUN_FIELDS, optionsOf, readRun, touchRun } from "./runs"
import type { RunRow } from "./runs"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The import's controls (the panel contract): a scan started, the import
 * started with its options, a run stopped, its failed items tried again.
 * Each under the channel's import lock, so one run a channel works at a
 * time (the partial unique index holds it in the database too); the work
 * itself is a background job (`marketplaces.import`), every marketplace
 * call in the worker.
 */

export const IMPORT_JOB = "marketplaces.import"
export type ImportPhase = "scan" | "import"

const MARKET = { market: DEFAULT_MARKET }

const underImportLock = <T>(
  container: Container,
  channel: MarketplaceChannelName,
  work: () => Promise<T>
) => underChannelLock(container, channel, "imports", work, 5, 60)

async function activeRun(
  container: Container,
  channel: MarketplaceChannelName,
  except?: string
): Promise<RunRow | null> {
  const rows = (await marketplaceOf(container).listMarketplaceImportRuns(
    { channel, ...MARKET, status: [...ACTIVE_RUN_STATUSES] },
    { select: [...RUN_FIELDS], take: 5 }
  )) as RunRow[]
  return rows.find((row) => row.id !== except) ?? null
}

/** The run's job queued; a queue that refused leaves the run as it was before (`revert`). */
export async function queueImportJob(
  container: Container,
  input: { channel: MarketplaceChannelName; run_id: string; phase: ImportPhase },
  requestedBy: string | null,
  revert: Partial<RunRow>
): Promise<string> {
  try {
    const { result } = await enqueueAsyncJobWorkflow(container as MedusaContainer).run({
      input: { type: IMPORT_JOB, input, requested_by: requestedBy },
    })
    await touchRun(container, input.run_id, { job_id: result.id })
    return result.id
  } catch (error) {
    logger.warn({
      event: "marketplaces.import_queue_failed",
      channel: input.channel,
      err: errorSummary(error),
    })
    await touchRun(container, input.run_id, {
      ...revert,
      last_error: "marketplaces.import_queue_failed",
    })
    throw error
  }
}

/** A new scan; a reviewed run not imported yet gives way to it. */
export async function startScan(
  container: Container,
  channel: MarketplaceChannelName,
  includeArchived: boolean,
  requestedBy: string | null
): Promise<RunRow> {
  const runId = await underImportLock(container, channel, async () => {
    if (await activeRun(container, channel)) {
      throw new ConflictError("marketplaces.import_active")
    }
    const marketplace = marketplaceOf(container)
    const now = new Date()
    const ready = await marketplace.listMarketplaceImportRuns(
      { channel, ...MARKET, status: "ready" },
      { select: ["id"], take: null }
    )
    for (const row of ready) {
      await touchRun(container, row.id, { status: "cancelled", finished_at: now })
    }
    await closeImportIssues(container, channel, now)
    const run = await marketplace.createMarketplaceImportRuns({
      channel,
      ...MARKET,
      status: "queued",
      include_archived: includeArchived,
      requested_by: requestedBy,
      heartbeat_at: now,
    } as never)
    const id = (run as unknown as { id: string }).id
    await queueImportJob(container, { channel, run_id: id, phase: "scan" }, requestedBy, {
      status: "failed",
      finished_at: now,
    })
    return id
  })
  return readRun(container, channel, runId)
}

/** The run's chosen items imported with the shop's options. */
export async function startImport(
  container: Container,
  channel: MarketplaceChannelName,
  runId: string,
  options: ImportOptions,
  requestedBy: string | null
): Promise<RunRow> {
  await underImportLock(container, channel, async () => {
    const run = await readRun(container, channel, runId)
    if (run.status !== "ready" && run.status !== "done") {
      throw new ConflictError("marketplaces.import_not_ready")
    }
    if (await activeRun(container, channel, runId)) {
      throw new ConflictError("marketplaces.import_active")
    }
    assertFreshScan(run)
    if (options.price_rule === "percent" && options.percent === null) {
      throw new ValidationError("marketplaces.import_percent_required", { field: "percent" })
    }
    const marketplace = marketplaceOf(container)
    const counts = await marketplace.importCounts(runId)
    if (counts.selected === 0) {
      throw new ValidationError("marketplaces.import_nothing_selected")
    }
    const creates = await marketplace.listMarketplaceImportItems(
      { run_id: runId, status: "pending", action: "create" },
      { select: ["id"], take: null }
    )
    const allowance = await productAllowance(container)
    if (allowance !== null && creates.length > allowance) {
      throw new MedusaError(MedusaError.Types.FORBIDDEN, "marketplaces.import_plan_limit")
    }
    await begin(container, run, options, requestedBy)
  })
  return readRun(container, channel, runId)
}

/**
 * The scan's prices and stock are what the import fixes on the listings it
 * adopts: a scan past `IMPORT_SCAN_MAX_AGE_MS` is scanned again first
 * (PR #690 review O2). A retry of a stale run likewise.
 */
function assertFreshScan(run: Pick<RunRow, "scanned_at">, now: Date = new Date()): void {
  if (scanIsStale(run.scanned_at, now)) {
    throw new ConflictError("marketplaces.import_scan_stale")
  }
}

async function begin(
  container: Container,
  run: RunRow,
  options: ImportOptions,
  requestedBy: string | null
) {
  const previous: { status: ImportRunStatus; finished_at: Date | null } = {
    status: run.status,
    finished_at: run.finished_at,
  }
  await touchRun(container, run.id, {
    status: "importing",
    options,
    import_started_at: run.import_started_at ?? new Date(),
    finished_at: null,
    cancel_requested: false,
    last_error: null,
    // Resumed afresh: the recovery job's count starts again
    recoveries: 0,
  })
  await queueImportJob(
    container,
    { channel: run.channel as MarketplaceChannelName, run_id: run.id, phase: "import" },
    requestedBy,
    previous
  )
}

/** Stopped: at once before the import, after the item in hand during it. */
export async function cancelRun(
  container: Container,
  channel: MarketplaceChannelName,
  runId: string
): Promise<RunRow> {
  await underImportLock(container, channel, async () => {
    const run = await readRun(container, channel, runId)
    if (run.status === "done" || run.status === "failed" || run.status === "cancelled") {
      throw new ConflictError("marketplaces.import_finished")
    }
    await touchRun(
      container,
      runId,
      run.status === "importing"
        ? { cancel_requested: true }
        : { status: "cancelled", cancel_requested: true, finished_at: new Date() }
    )
  })
  return readRun(container, channel, runId)
}

/** The failed items (all, or those named) pending again, the import run again with its options. */
export async function retryRun(
  container: Container,
  channel: MarketplaceChannelName,
  runId: string,
  ids: readonly string[] | undefined,
  requestedBy: string | null
): Promise<RunRow> {
  await underImportLock(container, channel, async () => {
    const run = await readRun(container, channel, runId)
    if (run.status !== "done" && run.status !== "failed" && run.status !== "cancelled") {
      throw new ConflictError("marketplaces.import_not_retryable")
    }
    if (await activeRun(container, channel, runId)) {
      throw new ConflictError("marketplaces.import_active")
    }
    // A run stopped before its scan finished has nothing chosen to retry; the checks below say so
    if (run.scanned_at !== null) {
      assertFreshScan(run)
    }
    const marketplace = marketplaceOf(container)
    const failed = await marketplace.listMarketplaceImportItems(
      { run_id: runId, status: "failed", ...(ids && ids.length > 0 ? { id: [...ids] } : {}) },
      { select: ["id"], take: null }
    )
    // A run stopped midway also takes up the chosen items it left pending
    const left = ids && ids.length > 0 ? 0 : (await marketplace.importCounts(runId)).selected
    if (failed.length === 0 && left === 0) {
      throw new ValidationError("marketplaces.import_nothing_failed")
    }
    if (failed.length > 0) {
      await marketplace.updateMarketplaceImportItems({
        selector: { id: failed.map((row) => row.id) },
        data: { status: "pending", attempts: 0, error_code: null, claimed_at: null },
      })
    }
    // A run cancelled before it imported anything takes the defaults
    await begin(container, run, optionsOf(run.options), requestedBy)
  })
  return readRun(container, channel, runId)
}
