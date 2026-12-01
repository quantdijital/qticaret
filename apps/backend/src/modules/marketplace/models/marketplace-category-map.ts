import { model } from "@medusajs/framework/utils"
import { MARKETPLACE_CHANNELS } from "./marketplace-channel"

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
    channel: model.enum([...MARKETPLACE_CHANNELS]),
    /** Ours: a Medusa product category. */
    category_id: model.text(),
    remote_category_id: model.number(),
    attribute_map: model.json(),
    /** The marketplace's brand id for the category's products; P3 asks for it. */
    brand_remote_id: model.number().nullable(),
  })
  .indexes([{ on: ["channel", "category_id"], unique: true, where: "deleted_at IS NULL" }])
