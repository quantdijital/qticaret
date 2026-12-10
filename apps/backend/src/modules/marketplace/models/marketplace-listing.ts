import { model } from "@medusajs/framework/utils"
import { LISTING_STATUSES } from "../../../lib/marketplaces/listing"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

/**
 * One of our variants on a channel (docs/entegrasyonlar/pazaryeri-
 * standardi.md §4, T-P3): its status (the badge), the key it was sent
 * under (frozen: a barcode changed afterwards is `key_changed`, never a
 * new listing on its own), the batch it waits in, the content's hash and
 * when our content changed since. Never deleted while orders may point at
 * it: a product removed pauses its listing. Stock and price columns are
 * T-P4's.
 */
export const MarketplaceListing = model
  .define("marketplace_listing", {
    id: model.id({ prefix: "mplst" }).primaryKey(),
    channel: model.text(),
    market: model.text().default(DEFAULT_MARKET),
    product_id: model.text(),
    variant_id: model.text(),
    /** The barcode or stock code (`capabilities.listingKey`); null until first sent or matched. */
    remote_key: model.text().nullable(),
    barcode: model.text().nullable(),
    remote_group_id: model.text().nullable(),
    remote_listing_id: model.text().nullable(),
    status: model.enum([...LISTING_STATUSES]).default("draft"),
    on_sale: model.boolean().default(false),
    /** The last problems, as shown on the badge's hover; the rows are `marketplace_issue`. */
    issues: model.json().nullable(),
    submit_ref: model.text().nullable(),
    submitted_at: model.dateTime().nullable(),
    /** The content as last sent (`contentHash`); our edits since set `content_dirty_at`. */
    content_hash: model.text().nullable(),
    content_dirty_at: model.dateTime().nullable(),
    /** The title as sent, digested: the marketplace's differing reads as a hand edit there. */
    sent_title_digest: model.text().nullable(),
    remote_differs: model.boolean().default(false),
    stock_price_hash: model.text().nullable(),
    last_sent_stock: model.number().nullable(),
    last_sent_price: model.bigNumber().nullable(),
    currency: model.text().nullable(),
    /** The product's own remote category over the mapping; kept on each of its variants' rows. */
    remote_category_override: model.text().nullable(),
    price_override: model.json().nullable(),
    last_read_at: model.dateTime().nullable(),
    /** The stock-price batch whose line result is still awaited (T-P4); null once read. */
    stock_batch_ref: model.text().nullable(),
    stock_sent_at: model.dateTime().nullable(),
    /** What stood before the awaited batch (kuruş, units): put back if the batch refuses the line. */
    stock_prev_stock: model.number().nullable(),
    stock_prev_price: model.bigNumber().nullable(),
    /**
     * Adopted from the marketplace by the product import (adr/0092 Ek
     * 2026-12-03): no 0 stock goes to it before a stock was sent once or
     * the shop chose (review C2: a live listing is never zeroed unasked).
     */
    zero_guard: model.boolean().default(false),
    /**
     * The marketplace's own sale and struck-through price (kuruş) the
     * product import read on an adopted listing, and the day it adopted
     * them (`{ sale, list, adopted_on }`, PR #690 review C1/O1): the list
     * price goes unchanged for `REFERENCE_DAYS` while the sale price
     * stands, then this is cleared for good. Written only by the import.
     */
    marketplace_prices: model.json().nullable(),
  })
  .indexes([
    { on: ["channel", "market", "variant_id"], unique: true, where: "deleted_at IS NULL" },
    {
      on: ["channel", "market", "remote_key"],
      unique: true,
      where: "remote_key IS NOT NULL AND deleted_at IS NULL",
    },
    { on: ["channel", "market", "status"], where: "deleted_at IS NULL" },
    { on: ["product_id"], where: "deleted_at IS NULL" },
    {
      on: ["channel", "market", "stock_batch_ref"],
      where: "stock_batch_ref IS NOT NULL AND deleted_at IS NULL",
    },
  ])
