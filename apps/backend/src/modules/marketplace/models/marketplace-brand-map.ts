import { model } from "@medusajs/framework/utils"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

/**
 * One of our brands as a channel knows it (docs/entegrasyonlar/pazaryeri-
 * standardi.md §4, T-P3): the marketplace's brand id where it has a list
 * (Trendyol `brands: "lookup"`), else the text it takes (N11 free text).
 * A product whose brand has no row here is not sent (`brand_unknown`).
 */
export const MarketplaceBrandMap = model
  .define("marketplace_brand_map", {
    id: model.id({ prefix: "mpbrd" }).primaryKey(),
    channel: model.text(),
    market: model.text().default(DEFAULT_MARKET),
    /** Ours: the `brands` module's id. */
    brand_id: model.text(),
    remote_id: model.text().nullable(),
    remote_name: model.text().nullable(),
  })
  .indexes([{ on: ["channel", "market", "brand_id"], unique: true, where: "deleted_at IS NULL" }])
