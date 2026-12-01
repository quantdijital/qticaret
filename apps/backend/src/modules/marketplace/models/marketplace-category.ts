import { model } from "@medusajs/framework/utils"
import { MARKETPLACE_CHANNELS } from "./marketplace-channel"

/**
 * A marketplace's category, cached (docs/entegrasyonlar/pazaryeri.md §4
 * `marketplace_category_cache`): the tree is read weekly, a leaf's
 * attributes when it is first mapped (and with the tree after that).
 * No personal data.
 */
export const MarketplaceCategory = model
  .define("marketplace_category", {
    id: model.id({ prefix: "mpcat" }).primaryKey(),
    channel: model.enum([...MARKETPLACE_CHANNELS]),
    remote_id: model.number(),
    parent_remote_id: model.number().nullable(),
    name: model.text(),
    /** `Giyim > Kadın > Elbise`: what the panel searches and shows. */
    path: model.text(),
    /** Products go only in a leaf. */
    leaf: model.boolean().default(false),
    /** `CategoryAttribute[]` (lib/marketplaces/trendyol/catalog.ts); null until read. */
    attributes: model.json().nullable(),
    attributes_fetched_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["channel", "remote_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["channel", "leaf"], where: "deleted_at IS NULL" },
  ])
