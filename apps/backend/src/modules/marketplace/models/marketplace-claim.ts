import { model } from "@medusajs/framework/utils"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

/**
 * A buyer's return asked on a marketplace (T-P8; standard §4
 * `marketplace_claim`), unique by the marketplace's claim id.
 *
 * `status` is ours: `created` (the parcel not with the shop yet),
 * `waiting` (decide), `approving`/`rejecting` (the shop decided, the job
 * sends it), `approved`, `rejected`, `in_analysis` (the marketplace looks
 * at a rejection), `closed` (cancelled). Moves are conditional on the
 * status they leave (`moveClaim`): the panel and the job never both win.
 *
 * `items` holds each unit as the marketplace has it (its id, its line, the
 * marketplace's reason as it came and ours, the buyer's note, the
 * marketplace's status). An approved claim is recorded in Medusa as a
 * return through our return requests (`return_request_id`, received and
 * refunded on the system provider: no money moves, adr/0092 §2);
 * `record_state` `pending` → `done`, or `failed` after its attempts.
 */
export const MarketplaceClaim = model
  .define("marketplace_claim", {
    id: model.id({ prefix: "mpclm" }).primaryKey(),
    channel: model.text(),
    market: model.text().default(DEFAULT_MARKET),
    remote_claim_id: model.text(),
    remote_order_number: model.text(),
    marketplace_order_id: model.text().nullable(),
    order_id: model.text().nullable(),
    status: model.text(),
    remote_status: model.text(),
    items: model.json(),
    claimed_at: model.dateTime(),
    remote_updated_at: model.dateTime().nullable(),
    /** First seen waiting; the marketplace accepts by itself 48 hours later. */
    waiting_since: model.dateTime().nullable(),
    deadline_at: model.dateTime().nullable(),
    deadline_alerted_at: model.dateTime().nullable(),
    auto_accepted: model.boolean().default(false),
    /** The shop's decision, kept until sent (a reason id and text for a rejection). */
    restock: model.boolean().default(false),
    reject_reason_id: model.text().nullable(),
    reject_text: model.text().nullable(),
    decided_by: model.text().nullable(),
    decided_at: model.dateTime().nullable(),
    decision_attempts: model.number().default(0),
    decision_retry_after: model.dateTime().nullable(),
    /** The last failure's `IssueCode` (send or record); null after a success. */
    decision_error: model.text().nullable(),
    /** When the decision last went out: not sent again while it may still show (T-P8 follow-up). */
    decision_sent_at: model.dateTime().nullable(),
    /** `pending` → `done`; `unbound` waits for its order or lines; `failed`, `skipped`. */
    record_state: model.text().nullable(),
    record_attempts: model.number().default(0),
    record_retry_after: model.dateTime().nullable(),
    record_error: model.text().nullable(),
    return_request_id: model.text().nullable(),
    /** The buyer erased (D6): their note and the rejection's text gone, none written again. */
    erased_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["channel", "market", "remote_claim_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["channel", "status"], where: "deleted_at IS NULL" },
    { on: ["order_id"], where: "deleted_at IS NULL" },
  ])
