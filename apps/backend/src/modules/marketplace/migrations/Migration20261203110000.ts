import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * T-P4's stock and price (docs/entegrasyonlar/pazaryeri-standardi.md §4):
 * the channel's sent-price history (the ten-day reference), a listing's
 * awaited stock-price batch, and the channel's halt, early-run and last-run
 * marks. Additive only.
 */
export class Migration20261203110000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_channel" add column if not exists "stock_halt" text check ("stock_halt" in ('paused', 'zeroed')) null, add column if not exists "stock_dirty_at" timestamptz null, add column if not exists "stock_synced_at" timestamptz null;`
    )
    this.addSql(
      `alter table if exists "marketplace_listing" add column if not exists "stock_batch_ref" text null, add column if not exists "stock_sent_at" timestamptz null, add column if not exists "stock_prev_stock" integer null, add column if not exists "stock_prev_price" numeric null, add column if not exists "raw_stock_prev_price" jsonb null;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_listing_channel_market_stock_batch_ref" ON "marketplace_listing" ("channel", "market", "stock_batch_ref") WHERE stock_batch_ref IS NOT NULL AND deleted_at IS NULL;`
    )

    this.addSql(
      `create table if not exists "marketplace_price_history" ("id" text not null, "channel" text not null, "market" text not null default 'default', "listing_id" text not null, "day" text not null, "min_price" numeric not null, "raw_min_price" jsonb not null, "last_price" numeric not null, "raw_last_price" jsonb not null, "prev_price" numeric null, "raw_prev_price" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_price_history_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_price_history_deleted_at" ON "marketplace_price_history" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_price_history_channel_market_listing_id_day_unique" ON "marketplace_price_history" ("channel", "market", "listing_id", "day") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_price_history_listing_id" ON "marketplace_price_history" ("listing_id") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "marketplace_price_history" cascade;`)
    this.addSql(`drop index if exists "IDX_marketplace_listing_channel_market_stock_batch_ref";`)
    this.addSql(
      `alter table if exists "marketplace_listing" drop column if exists "stock_batch_ref", drop column if exists "stock_sent_at", drop column if exists "stock_prev_stock", drop column if exists "stock_prev_price", drop column if exists "raw_stock_prev_price";`
    )
    this.addSql(
      `alter table if exists "marketplace_channel" drop column if exists "stock_halt", drop column if exists "stock_dirty_at", drop column if exists "stock_synced_at";`
    )
  }
}
