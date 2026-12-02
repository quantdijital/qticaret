import { model } from "@medusajs/framework/utils"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

/**
 * One of our product categories mapped to a marketplace leaf category
 * (docs/entegrasyonlar/pazaryeri.md §4, §10 step 2), with where each of its
 * attributes takes its value from (`AttributeMap`, lib/marketplaces/
 * mapping.ts). A map may be saved incomplete; the panel shows what is
 * missing, and listings (P3) wait for it.
 */
export const MarketplaceCategoryMap = model
  .define("marketplace_category_map", {
    id: model.id({ prefix: "mpmap" }).primaryKey(),
    /** A name in `MARKETPLACE_CHANNELS`; text, checked by Zod (a new channel needs no migration). */
    channel: model.text(),
    /** The marketplace within the channel (Amazon DE, FR…); the Turkish channels use `default`. */
    market: model.text().default(DEFAULT_MARKET),
    /** Ours: a Medusa product category. */
    category_id: model.text(),
    remote_category_id: model.text(),
    attribute_map: model.json(),
  })
  .indexes([
    { on: ["channel", "market", "category_id"], unique: true, where: "deleted_at IS NULL" },
  ])
