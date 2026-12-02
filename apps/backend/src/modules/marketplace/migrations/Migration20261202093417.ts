import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * T-P3's listings (docs/entegrasyonlar/pazaryeri-standardi.md §4): a
 * variant on a channel with its status and frozen key, our brands as the
 * channel knows them, and the channel's listing settings. Additive only.
 */
export class Migration20261202093417 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_channel" add column if not exists "listing_settings" jsonb null;`
    )

    this.addSql(
      `create table if not exists "marketplace_listing" ("id" text not null, "channel" text not null, "market" text not null default 'default', "product_id" text not null, "variant_id" text not null, "remote_key" text null, "barcode" text null, "remote_group_id" text null, "remote_listing_id" text null, "status" text check ("status" in ('draft', 'pending_batch', 'pending_approval', 'active', 'rejected', 'needs_document', 'error', 'paused', 'delisted')) not null default 'draft', "on_sale" boolean not null default false, "issues" jsonb null, "submit_ref" text null, "submitted_at" timestamptz null, "content_hash" text null, "content_dirty_at" timestamptz null, "sent_title_digest" text null, "remote_differs" boolean not null default false, "stock_price_hash" text null, "last_sent_stock" integer null, "last_sent_price" numeric null, "raw_last_sent_price" jsonb null, "currency" text null, "remote_category_override" text null, "price_override" jsonb null, "last_read_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_listing_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_listing_deleted_at" ON "marketplace_listing" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_listing_channel_market_variant_id_unique" ON "marketplace_listing" ("channel", "market", "variant_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_listing_channel_market_remote_key_unique" ON "marketplace_listing" ("channel", "market", "remote_key") WHERE remote_key IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_listing_channel_market_status" ON "marketplace_listing" ("channel", "market", "status") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_listing_product_id" ON "marketplace_listing" ("product_id") WHERE deleted_at IS NULL;`
    )

    this.addSql(
      `create table if not exists "marketplace_brand_map" ("id" text not null, "channel" text not null, "market" text not null default 'default', "brand_id" text not null, "remote_id" text null, "remote_name" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_brand_map_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_brand_map_deleted_at" ON "marketplace_brand_map" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_brand_map_channel_market_brand_id_unique" ON "marketplace_brand_map" ("channel", "market", "brand_id") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "marketplace_brand_map" cascade;`)
    this.addSql(`drop table if exists "marketplace_listing" cascade;`)
    this.addSql(
      `alter table if exists "marketplace_channel" drop column if exists "listing_settings";`
    )
  }
}
