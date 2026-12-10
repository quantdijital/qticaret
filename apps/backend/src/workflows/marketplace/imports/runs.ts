import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { importOptionsSchema } from "../../../lib/marketplaces/import/types"
import type {
  ImportAction,
  ImportDecision,
  ImportItemStatus,
  ImportOptions,
  ImportRunStatus,
  ItemVariant,
} from "../../../lib/marketplaces/import/types"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import type { ImportCountsRow } from "../../../modules/marketplace/sql-imports"
import { marketplaceOf } from "../listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A product import run and its items as the workflows read and the panel
 * sees them (the contract: `GET /admin/marketplaces/:channel/imports…`).
 */

export interface RunRow {
  id: string
  channel: string
  status: ImportRunStatus
  include_archived: boolean
  options: unknown
  scanned_pages: number
  scanned_rows: number
  skipped_rows: number
  truncated: boolean
  requested_by: string | null
  job_id: string | null
  heartbeat_at: Date | null
  recoveries: number
  started_at: Date | null
  scanned_at: Date | null
  import_started_at: Date | null
  finished_at: Date | null
  cancel_requested: boolean
  last_error: string | null
  created_at: Date
}

export const RUN_FIELDS = [
  "id",
  "channel",
  "status",
  "include_archived",
  "options",
  "scanned_pages",
  "scanned_rows",
  "skipped_rows",
  "truncated",
  "requested_by",
  "job_id",
  "heartbeat_at",
  "recoveries",
  "started_at",
  "scanned_at",
  "import_started_at",
  "finished_at",
  "cancel_requested",
  "last_error",
  "created_at",
] as const

export interface ItemRow {
  id: string
  run_id: string
  remote_key: string
  title: string
  brand: string | null
  category_path: string | null
  image_url: string | null
  image_count: number
  remote_state: string
  variant_count: number
  payload: unknown
  variants: unknown
  decision: ImportDecision
  reason_code: string
  action: ImportAction | null
  target_product_id: string | null
  status: ImportItemStatus
  product_id: string | null
  error_code: string | null
  warnings: unknown
  attempts: number
  updated_at: Date
}

export const ITEM_FIELDS = [
  "id",
  "run_id",
  "remote_key",
  "title",
  "brand",
  "category_path",
  "image_url",
  "image_count",
  "remote_state",
  "variant_count",
  "payload",
  "variants",
  "decision",
  "reason_code",
  "action",
  "target_product_id",
  "status",
  "product_id",
  "error_code",
  "warnings",
  "attempts",
  "updated_at",
] as const

/** The run, of this channel; 404 `marketplaces.import_not_found` otherwise. */
export async function readRun(
  container: Container,
  channel: MarketplaceChannelName,
  id: string
): Promise<RunRow> {
  const [row] = (await marketplaceOf(container).listMarketplaceImportRuns(
    { id, channel, market: DEFAULT_MARKET },
    { select: [...RUN_FIELDS], take: 1 }
  )) as RunRow[]
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.import_not_found")
  }
  return row
}

/** The channel's newest run; null before the first. */
export async function latestRun(
  container: Container,
  channel: MarketplaceChannelName
): Promise<RunRow | null> {
  const [row] = (await marketplaceOf(container).listMarketplaceImportRuns(
    { channel, market: DEFAULT_MARKET },
    { select: [...RUN_FIELDS], order: { created_at: "DESC" }, take: 1 }
  )) as RunRow[]
  return row ?? null
}

/** The run's fields changed, its heartbeat with them. */
export async function touchRun(
  container: Container,
  id: string,
  data: Partial<Omit<RunRow, "id" | "channel" | "created_at">> = {}
): Promise<void> {
  await marketplaceOf(container).updateMarketplaceImportRuns({
    id,
    ...data,
    heartbeat_at: new Date(),
  } as never)
}

/** The run's stored options, read leniently (the defaults before the import starts). */
export const optionsOf = (stored: unknown): ImportOptions =>
  importOptionsSchema.safeParse(stored ?? {}).data ?? importOptionsSchema.parse({})

const iso = (value: Date | null) => (value ? new Date(value).toISOString() : null)

/** The counts as the panel reads them: the choices grouped under `by_action`. */
function countsView(counts: ImportCountsRow) {
  const { action_create, action_link, action_skip, action_unresolved, ...rest } = counts
  return {
    ...rest,
    by_action: {
      create: action_create,
      link: action_link,
      skip: action_skip,
      unresolved: action_unresolved,
    },
  }
}

export function runView(run: RunRow, counts: ImportCountsRow) {
  return {
    id: run.id,
    channel: run.channel,
    status: run.status,
    options: run.options ? optionsOf(run.options) : null,
    counts: countsView(counts),
    include_archived: run.include_archived,
    scanned_pages: run.scanned_pages,
    scanned_rows: run.scanned_rows,
    skipped_rows: run.skipped_rows,
    truncated: run.truncated,
    started_at: iso(run.started_at),
    scanned_at: iso(run.scanned_at),
    import_started_at: iso(run.import_started_at),
    finished_at: iso(run.finished_at),
    cancel_requested: run.cancel_requested,
    last_error: run.last_error,
    created_at: iso(run.created_at),
  }
}

/** A run with its counts, as the routes answer. */
export async function runAnswer(container: Container, run: RunRow) {
  return runView(run, await marketplaceOf(container).importCounts(run.id))
}

export const itemVariants = (stored: unknown): ItemVariant[] =>
  Array.isArray(stored) ? (stored as ItemVariant[]) : []

export function itemView(item: ItemRow) {
  return {
    id: item.id,
    run_id: item.run_id,
    remote_key: item.remote_key,
    title: item.title,
    brand: item.brand,
    category_path: item.category_path,
    image_url: item.image_url,
    image_count: item.image_count,
    remote_state: item.remote_state,
    variant_count: item.variant_count,
    // Our number beside the marketplace's (`quantity`) once adopted; none before
    variants: itemVariants(item.variants).map((variant) => ({
      ...variant,
      our_quantity: variant.our_quantity ?? null,
    })),
    decision: item.decision,
    reason_code: item.reason_code,
    action: item.action,
    target_product_id: item.target_product_id,
    status: item.status,
    product_id: item.product_id,
    error_code: item.error_code,
    warnings: Array.isArray(item.warnings) ? (item.warnings as string[]) : [],
    attempts: item.attempts,
    updated_at: iso(item.updated_at),
  }
}
