import { model } from "@medusajs/framework/utils"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

/**
 * A channel's sync of one kind (`catalog`, `orders`, `stock`, `listings`):
 * its last start, success and failure, one row per kind (docs/
 * entegrasyonlar/pazaryeri-standardi.md §3, §4). The panel's "last sync"
 * line, the health answer's sync age and `sync_stalled` (no success in
 * three intervals) read it. A stopped worker cannot report itself: the
 * age is what the control plane watches.
 */
export const MarketplaceSyncRun = model
  .define("marketplace_sync_run", {
    id: model.id({ prefix: "mpsync" }).primaryKey(),
    channel: model.text(),
    market: model.text().default(DEFAULT_MARKET),
    kind: model.text(),
    /** How often the kind runs; stalled after three of these without a success. */
    interval_minutes: model.number(),
    last_started_at: model.dateTime().nullable(),
    last_success_at: model.dateTime().nullable(),
    last_failure_at: model.dateTime().nullable(),
    /** The last failure's `IssueCode`; null after a success. */
    last_error: model.text().nullable(),
  })
  .indexes([{ on: ["channel", "market", "kind"], unique: true, where: "deleted_at IS NULL" }])
