import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261201125529 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_channel" drop constraint if exists "marketplace_channel_channel_market_unique";`
    )
    this.addSql(
      `alter table if exists "marketplace_category_map" drop constraint if exists "marketplace_category_map_channel_market_category_id_unique";`
    )
    this.addSql(
      `alter table if exists "marketplace_category" drop constraint if exists "marketplace_category_channel_market_remote_id_unique";`
    )
    this.addSql(
      `create table if not exists "marketplace_category" ("id" text not null, "channel" text check ("channel" in ('trendyol')) not null, "market" text not null default 'default', "remote_id" text not null, "parent_remote_id" text null, "name" text not null, "path" text not null, "leaf" boolean not null default false, "attributes" jsonb null, "attributes_fetched_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_category_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_category_deleted_at" ON "marketplace_category" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_category_channel_market_remote_id_unique" ON "marketplace_category" ("channel", "market", "remote_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_category_channel_market_leaf" ON "marketplace_category" ("channel", "market", "leaf") WHERE deleted_at IS NULL;`
    )
    // Security review D4: the path search (`ILIKE '%word%'`) through trigrams, not the whole
    // tree. `pg_trgm` is trusted (the search index creates it too; module migrations run in no
    // fixed order). Only this module's SQL reads it: it stays out of the ORM snapshot.
    this.addSql(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`)
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_category_path_trgm" ON "marketplace_category" USING gin ("path" gin_trgm_ops) WHERE deleted_at IS NULL;`
    )

    this.addSql(
      `create table if not exists "marketplace_category_map" ("id" text not null, "channel" text check ("channel" in ('trendyol')) not null, "market" text not null default 'default', "category_id" text not null, "remote_category_id" text not null, "attribute_map" jsonb not null, "brand_remote_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_category_map_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_category_map_deleted_at" ON "marketplace_category_map" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_category_map_channel_market_category_id_unique" ON "marketplace_category_map" ("channel", "market", "category_id") WHERE deleted_at IS NULL;`
    )

    this.addSql(
      `create table if not exists "marketplace_channel" ("id" text not null, "channel" text check ("channel" in ('trendyol')) not null, "market" text not null default 'default', "enabled" boolean not null default false, "catalog_refreshed_at" timestamptz null, "catalog_error" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_channel_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_channel_deleted_at" ON "marketplace_channel" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_channel_channel_market_unique" ON "marketplace_channel" ("channel", "market") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "marketplace_category" cascade;`)

    this.addSql(`drop table if exists "marketplace_category_map" cascade;`)

    this.addSql(`drop table if exists "marketplace_channel" cascade;`)
  }
}
