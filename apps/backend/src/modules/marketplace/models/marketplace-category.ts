import { model } from "@medusajs/framework/utils"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

/**
 * A marketplace's category, cached (docs/entegrasyonlar/pazaryeri.md §4
 * `marketplace_category_cache`): the tree is read weekly, a leaf's
 * attributes when it is first mapped (and with the tree after that).
 * No personal data.
 */
export const MarketplaceCategory = model
  .define("marketplace_category", {
    id: model.id({ prefix: "mpcat" }).primaryKey(),
    /** A name in `MARKETPLACE_CHANNELS`; text, checked by Zod (a new channel needs no migration). */
    channel: model.text(),
    /** The marketplace within the channel (Amazon DE, FR…); the Turkish channels use `default`. */
    market: model.text().default(DEFAULT_MARKET),
    remote_id: model.text(),
    parent_remote_id: model.text().nullable(),
    name: model.text(),
    /** `Giyim > Kadın > Elbise`: what the panel searches and shows. */
    path: model.text(),
    /** Products go only in a leaf. */
    leaf: model.boolean().default(false),
    /** `RemoteAttribute[]` (lib/marketplaces/types.ts); null until read. */
    attributes: model.json().nullable(),
    attributes_fetched_at: model.dateTime().nullable(),
    /** The last refresh whose tree held it; the ones before a full refresh are gone. */
    seen_at: model.dateTime(),
  })
  .indexes([
    { on: ["channel", "market", "remote_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["channel", "market", "leaf"], where: "deleted_at IS NULL" },
  ])
