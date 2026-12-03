import { model } from "@medusajs/framework/utils"
import {
  IMPORT_ACTIONS,
  IMPORT_DECISIONS,
  IMPORT_ITEM_STATUSES,
  IMPORT_RUN_STATUSES,
} from "../../../lib/marketplaces/import/types"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

/**
 * One import of a channel's products into our catalogue (adr/0092 Ek
 * 2026-12-03): scanned first (read and classified, nothing written to the
 * catalogue), reviewed by the shop, then imported. At most one run a
 * channel works at a time (`queued`, `scanning`, `importing`: the partial
 * unique index). Its counts are its items', counted when read.
 */
export const MarketplaceImportRun = model
  .define("marketplace_import_run", {
    id: model.id({ prefix: "mpimr" }).primaryKey(),
    channel: model.text(),
    market: model.text().default(DEFAULT_MARKET),
    status: model.enum([...IMPORT_RUN_STATUSES]).default("queued"),
    include_archived: model.boolean().default(false),
    /** `ImportOptions`, written when the import starts. */
    options: model.json().nullable(),
    scanned_pages: model.number().default(0),
    scanned_rows: model.number().default(0),
    /** Rows the marketplace gave that did not read (a malformed line). */
    skipped_rows: model.number().default(0),
    /** The scan stopped at `SCAN_MAX_ROWS`: the rest is for a later run. */
    truncated: model.boolean().default(false),
    requested_by: model.text().nullable(),
    job_id: model.text().nullable(),
    /** The last sign of life of the job working it; the recovery job resumes a silent one. */
    heartbeat_at: model.dateTime().nullable(),
    /** Times the recovery job resumed it since it was started or tried again (`RUN_RECOVERIES_MAX`). */
    recoveries: model.number().default(0),
    started_at: model.dateTime().nullable(),
    scanned_at: model.dateTime().nullable(),
    import_started_at: model.dateTime().nullable(),
    finished_at: model.dateTime().nullable(),
    cancel_requested: model.boolean().default(false),
    /** An i18n key (`marketplaces.import_…`); never the marketplace's text. */
    last_error: model.text().nullable(),
  })
  .indexes([
    { on: ["channel", "market", "created_at"], where: "deleted_at IS NULL" },
    {
      on: ["channel", "market"],
      unique: true,
      where: "status IN ('queued', 'scanning', 'importing') AND deleted_at IS NULL",
    },
  ])

/**
 * One remote product (its variants grouped) in a run: what the scan made
 * of it (`decision`, `reason_code`), what the shop chose (`action`,
 * `target_product_id`), and what the import did (`status`, `product_id`,
 * `error_code`, `warnings`). `payload` keeps the remote content the import
 * writes (cut and checked by the adapter); `variants` each variant's codes,
 * numbers (kuruş) and match.
 */
export const MarketplaceImportItem = model
  .define("marketplace_import_item", {
    id: model.id({ prefix: "mpimi" }).primaryKey(),
    run_id: model.text(),
    channel: model.text(),
    market: model.text().default(DEFAULT_MARKET),
    remote_key: model.text(),
    title: model.text(),
    brand: model.text().nullable(),
    category_path: model.text().nullable(),
    image_url: model.text().nullable(),
    image_count: model.number().default(0),
    remote_state: model.text(),
    variant_count: model.number(),
    payload: model.json(),
    variants: model.json(),
    /** Lower-case title and codes, for the panel's search. */
    search: model.text(),
    decision: model.enum([...IMPORT_DECISIONS]),
    reason_code: model.text(),
    action: model.enum([...IMPORT_ACTIONS]).nullable(),
    target_product_id: model.text().nullable(),
    status: model.enum([...IMPORT_ITEM_STATUSES]).default("pending"),
    product_id: model.text().nullable(),
    error_code: model.text().nullable(),
    warnings: model.json().nullable(),
    attempts: model.number().default(0),
    /** Set while a job works the item; an old one is a dead job's (`ITEM_CLAIM_STALE_MS`). */
    claimed_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["run_id", "remote_key"], unique: true, where: "deleted_at IS NULL" },
    { on: ["run_id", "decision"], where: "deleted_at IS NULL" },
    { on: ["run_id", "status"], where: "deleted_at IS NULL" },
  ])
