import { model } from "@medusajs/framework/utils"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

/**
 * One marketplace order, one Medusa order (docs/entegrasyonlar/pazaryeri-
 * standardi.md §4, adr/0092 §4): unique by the marketplace's order number,
 * never by a package id (a split package is the same order). No personal
 * data here: numbers, money, statuses. `order_id` is null while the order
 * only waits (`awaiting`: Trendyol's package not yet processable, held as a
 * reservation alone) or while its lines match no listing (`unmatched`). `importing` is claimed by one run (C2); `failed`
 * is read again (its row stays, an order bound in `order_id` is reused).
 */
export const MarketplaceOrder = model
  .define("marketplace_order", {
    id: model.id({ prefix: "mpord" }).primaryKey(),
    channel: model.text(),
    market: model.text().default(DEFAULT_MARKET),
    remote_order_number: model.text(),
    order_id: model.text().nullable(),
    state: model
      .enum(["awaiting", "unmatched", "importing", "failed", "open", "cancelled"])
      .default("open"),
    currency: model.text(),
    /** Kuruş, the marketplace's total for the order. */
    remote_total: model.bigNumber(),
    remote_status: model.text(),
    buyer_kind: model.enum(["individual", "corporate"]).default("individual"),
    imported_at: model.dateTime().nullable(),
    /** Imports (or reads) that came to nothing; past 10 the runs stop trying by themselves. */
    import_attempts: model.number().default(0),
    /** A failed row is not taken again before this (5 min doubling to 6 h). */
    retry_after: model.dateTime().nullable(),
  })
  .indexes([
    {
      on: ["channel", "market", "remote_order_number"],
      unique: true,
      where: "deleted_at IS NULL",
    },
    { on: ["order_id"], where: "deleted_at IS NULL" },
  ])

/** One of the order's packages; a split one points to what replaced it (`superseded_by`). */
export const MarketplacePackage = model
  .define("marketplace_package", {
    id: model.id({ prefix: "mppkg" }).primaryKey(),
    channel: model.text(),
    market: model.text().default(DEFAULT_MARKET),
    marketplace_order_id: model.text(),
    remote_package_id: model.text(),
    remote_status: model.text(),
    /** The shared word (`PackageStage`). */
    stage: model.text(),
    last_pushed_status: model.text().nullable(),
    fulfillment_mode: model.enum(["marketplace_label", "own_carrier"]).nullable(),
    fulfillment_id: model.text().nullable(),
    ship_by_at: model.dateTime().nullable(),
    cargo_tracking_number: model.text().nullable(),
    invoice_link_sent_at: model.dateTime().nullable(),
    superseded_by: model.text().nullable(),
    remote_updated_at: model.dateTime().nullable(),
    /** The marketplace's carrier, as it names it (read). */
    carrier_name: model.text().nullable(),
    /**
     * T-P7a's queue on the row: the furthest step wanted (`PushStep`),
     * what it needs (the invoice's number, the own carrier's tracking
     * number), the attempts and when the next is due. The job sends one
     * step at a time and clears `push_target` when nothing is left.
     */
    push_target: model.text().nullable(),
    invoice_number: model.text().nullable(),
    own_tracking_number: model.text().nullable(),
    push_attempts: model.number().default(0),
    push_retry_after: model.dateTime().nullable(),
    /** The last failure's `IssueCode`; null after a success. */
    push_error: model.text().nullable(),
    /** The agreed carrier's label kept on the parcel (its fulfillment's data). */
    label_stored_at: model.dateTime().nullable(),
    /**
     * T-P7b: our e-invoice the package carries (`invoice_by: ours`), the PDF
     * the shop gave for one made elsewhere (private store), the document
     * waiting to go (`link`/`file`; sent: `invoice_link_sent_at`) and the
     * invoice's date as the marketplace takes it.
     */
    invoice_id: model.text().nullable(),
    invoice_file_id: model.text().nullable(),
    invoice_doc: model.text().nullable(),
    invoice_issued_at: model.dateTime().nullable(),
    /** The public invoice link closed: the buyer's data erased (KVKK, PR #648 review D1). */
    invoice_link_revoked_at: model.dateTime().nullable(),
    /**
     * T-P8: the shop's cancel of some lines ("tedarik edilemedi"), waiting
     * for the job to tell the marketplace (`{ lines: [{ remote_line_id,
     * quantity }], reason, by, at }`); cleared once told or given up
     * (`cancel_error` then says why). Set only when none waits.
     */
    cancel_request: model.json().nullable(),
    cancel_attempts: model.number().default(0),
    cancel_retry_after: model.dateTime().nullable(),
    cancel_error: model.text().nullable(),
  })
  .indexes([
    { on: ["channel", "market", "remote_package_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["marketplace_order_id"], where: "deleted_at IS NULL" },
    { on: ["channel", "push_target"], where: "push_target IS NOT NULL AND deleted_at IS NULL" },
    {
      name: "IDX_marketplace_package_invoice_doc",
      on: ["channel"],
      where: "invoice_doc IS NOT NULL AND invoice_link_sent_at IS NULL AND deleted_at IS NULL",
    },
  ])

/**
 * One line, unique by the marketplace's line id: a split moves it to the new
 * package, its Medusa line stays. The commission is kept per line (the
 * marketplace shows it about a month back only). `reservation_ids` holds an
 * awaiting package's reservations (no order yet; a variant of several inventory items has one per item); money in kuruş.
 */
export const MarketplaceOrderLine = model
  .define("marketplace_order_line", {
    id: model.id({ prefix: "mpln" }).primaryKey(),
    channel: model.text(),
    market: model.text().default(DEFAULT_MARKET),
    marketplace_package_id: model.text(),
    remote_line_id: model.text(),
    remote_key: model.text().nullable(),
    listing_id: model.text().nullable(),
    variant_id: model.text().nullable(),
    line_item_id: model.text().nullable(),
    reservation_ids: model.json().nullable(),
    quantity: model.number(),
    cancelled_quantity: model.number().default(0),
    unit_price: model.number(),
    seller_discount: model.number().default(0),
    marketplace_discount: model.number().default(0),
    commission_amount: model.number().nullable(),
    commission_rate: model.float().nullable(),
  })
  .indexes([
    { on: ["channel", "market", "remote_line_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["line_item_id"], where: "deleted_at IS NULL" },
    { on: ["marketplace_package_id"], where: "deleted_at IS NULL" },
  ])
