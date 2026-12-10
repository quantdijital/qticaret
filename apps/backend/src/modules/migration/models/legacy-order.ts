import { model } from "@medusajs/framework/utils"
import { LEGACY_ORDER_STATUSES } from "../../../lib/migration/legacy-order"

/**
 * An order from the shop's old platform (adr/0042 §4): shown on its
 * customer's page, never a live order here (no stock, invoice, accounting,
 * message or webhook follows from it). Its invoice was the old platform's.
 * Kept with its customer; erased with them (KVKK request) like an order's
 * personal fields.
 *
 * The short form (number, date, total, status, `lines`) is every source's;
 * the columns after `lines` are filled by a source that reads whole orders
 * (null for Shopify and file imports). Amounts are lira as the old shop
 * showed them.
 */
export const LegacyOrder = model
  .define("legacy_order", {
    id: model.id({ prefix: "lord" }).primaryKey(),
    source: model.text(),
    source_key: model.text(),
    number: model.text(),
    placed_at: model.dateTime(),
    currency_code: model.text(),
    total: model.bigNumber(),
    status: model.text(),
    customer_id: model.text().nullable(),
    /** The address the order went to, its e-mail: the customer's, erased with them. */
    email: model.text().nullable(),
    /** Title, SKU, quantity and line total: what was bought. */
    lines: model.json().default({}),
    /** The status mapped onto the platform's fixed list (`LEGACY_ORDER_STATUSES`). */
    status_code: model.enum([...LEGACY_ORDER_STATUSES]).nullable(),
    /** The old platform's own status, a custom one too, as it was. */
    source_status: model.text().nullable(),
    subtotal: model.bigNumber().nullable(),
    discount_total: model.bigNumber().nullable(),
    shipping_total: model.bigNumber().nullable(),
    fee_total: model.bigNumber().nullable(),
    tax_total: model.bigNumber().nullable(),
    refunded_total: model.bigNumber().nullable(),
    prices_include_tax: model.boolean().nullable(),
    /** The payment and shipping methods' titles, as the old shop named them. */
    payment_method: model.text().nullable(),
    shipping_method: model.text().nullable(),
    /** What the customer wrote with the order: theirs, erased with them. */
    customer_note: model.text().nullable(),
    paid_at: model.dateTime().nullable(),
    completed_at: model.dateTime().nullable(),
    /** When the old platform last changed it: a run updates the row only from a newer one. */
    source_modified_at: model.dateTime().nullable(),
    /**
     * When its customer was erased here (KVKK): a run never fills it again.
     * Rows erased before this column have the erased e-mail (backfilled).
     */
    erased_at: model.dateTime().nullable(),
    /** The whole order (`LegacyOrderDetail`, `v: 1`); addresses, notes and tracking are personal. */
    detail: model.json().nullable(),
  })
  .indexes([
    { on: ["source", "source_key"], unique: true, where: "deleted_at IS NULL" },
    { on: ["customer_id"] },
    { on: ["customer_id", "placed_at"] },
    // The panel's whole archive, newest first (`placed_at DESC, id DESC`, read backwards)
    { on: ["placed_at", "id"] },
  ])
