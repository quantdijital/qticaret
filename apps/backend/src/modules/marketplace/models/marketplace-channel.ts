import { model } from "@medusajs/framework/utils"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

export { MARKETPLACE_CHANNELS } from "../../../lib/marketplaces/types"
export type { MarketplaceChannelName } from "../../../lib/marketplaces/types"

/**
 * One marketplace the shop sells on (adr/0092 §1), one row per channel.
 * Its secrets are not here: they are `integration-credentials`'. P2 keeps
 * the catalogue's last refresh; the later PRs add the sales channel, the
 * price rule, the stock buffer and the cargo and invoice choices as their
 * features arrive.
 */
export const MarketplaceChannel = model
  .define("marketplace_channel", {
    id: model.id({ prefix: "mpch" }).primaryKey(),
    /** A name in `MARKETPLACE_CHANNELS`; text, checked by Zod (a new channel needs no migration). */
    channel: model.text(),
    /** The marketplace within the channel (Amazon DE, FR…); the Turkish channels use `default`. */
    market: model.text().default(DEFAULT_MARKET),
    /** The shop's switch (docs/entegrasyonlar/pazaryeri.md §9); the package flag decides first. */
    enabled: model.boolean().default(false),
    /** When the category tree was last read in full. */
    catalog_refreshed_at: model.dateTime().nullable(),
    /** The client's failure word of the last refresh (`auth`, `rate_limited`); null when it worked. */
    catalog_error: model.text().nullable(),
    /**
     * A suspicious tree's size (`suspicious_shrink`), held once: the same small
     * size read again next time is the marketplace's real tree and is applied.
     */
    catalog_pending_count: model.number().nullable(),
    /**
     * What runs (pazaryeri.md §9): `paused` stops listings and stock, never
     * order import; `suspended_auth` after the 401/403 threshold, lifted on
     * its own when the account works again (standard §3).
     */
    state: model
      .enum(["active", "paused", "paused_zero", "suspended_auth", "suspended_plan"])
      .default("active"),
    /**
     * The instance that connected the account (adr/0092 §10): a copy
     * restored elsewhere runs no job and takes no webhook until connected
     * again there. Null: not connected yet.
     */
    bound_instance: model.text().nullable(),
    webhook_id: model.text().nullable(),
    last_order_poll_at: model.dateTime().nullable(),
    last_order_window_end: model.dateTime().nullable(),
    /** The 401/403 streak (`nextAuthStreak`); zero after any success. */
    auth_failures: model.number().default(0),
    auth_failing_since: model.dateTime().nullable(),
    /** The last try of a suspended account, every thirty minutes. */
    auth_checked_at: model.dateTime().nullable(),
    /** What every listing takes (T-P3, `ListingSettings`): the VAT rate, the carrier's id. */
    listing_settings: model.json().nullable(),
    /** The Medusa sales channel its orders are placed in (adr/0092 §1); made on first need. */
    sales_channel_id: model.text().nullable(),
    /** When `state` last changed: a plan suspension keeps reading orders thirty days from it (§9). */
    state_changed_at: model.dateTime().nullable(),
    /**
     * Stock sending stopped by the state (T-P4): `paused` sent nothing,
     * `zeroed` sent 0 once. Back to `active`, everything is sent again.
     */
    stock_halt: model.enum(["paused", "zeroed"]).nullable(),
    /** A stock or price changed here since the last run: the next run comes early (debounced). */
    stock_dirty_at: model.dateTime().nullable(),
    /** The last stock-price run that went through. */
    stock_synced_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["channel", "market"], unique: true, where: "deleted_at IS NULL" }])
