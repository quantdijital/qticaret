import { model } from "@medusajs/framework/utils"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

/**
 * One row of a marketplace's settlement statement (entegrator-
 * ozellikleri.md §7.1, `lib/marketplaces/settlements.ts`): a sale, a
 * return, a discount and what it moved. Read only, never written to our
 * books. Money in kuruş, numeric columns; the rate in percent. One row a
 * marketplace id and kind: read again, it is updated (a payment date that
 * came later), never doubled. Financial data, no personal data.
 */
export const MarketplaceSettlement = model
  .define("marketplace_settlement", {
    id: model.id({ prefix: "mpstl" }).primaryKey(),
    channel: model.text(),
    market: model.text().default(DEFAULT_MARKET),
    remote_id: model.text(),
    transaction_type: model.text(),
    order_number: model.text().nullable(),
    package_id: model.text().nullable(),
    barcode: model.text().nullable(),
    transaction_at: model.dateTime(),
    payment_at: model.dateTime().nullable(),
    payment_order_id: model.text().nullable(),
    debt: model.bigNumber(),
    credit: model.bigNumber(),
    commission_rate: model.bigNumber().nullable(),
    commission_amount: model.bigNumber().nullable(),
    seller_revenue: model.bigNumber().nullable(),
    currency: model.text(),
  })
  .indexes([
    {
      on: ["channel", "market", "remote_id", "transaction_type"],
      unique: true,
      where: "deleted_at IS NULL",
    },
    { on: ["channel", "market", "transaction_at"], where: "deleted_at IS NULL" },
    { on: ["channel", "market", "barcode"], where: "deleted_at IS NULL" },
  ])
