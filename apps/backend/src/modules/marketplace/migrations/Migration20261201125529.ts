import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261201125529 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_channel" drop constraint if exists "marketplace_channel_channel_unique";`
    )
    this.addSql(
      `alter table if exists "marketplace_category_map" drop constraint if exists "marketplace_category_map_channel_category_id_unique";`
    )
    this.addSql(
      `alter table if exists "marketplace_category" drop constraint if exists "marketplace_category_channel_remote_id_unique";`
    )
    this.addSql(
      `create table if not exists "marketplace_category" ("id" text not null, "channel" text check ("channel" in ('trendyol')) not null, "remote_id" integer not null, "parent_remote_id" integer null, "name" text not null, "path" text not null, "leaf" boolean not null default false, "attributes" jsonb null, "attributes_fetched_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_category_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_category_deleted_at" ON "marketplace_category" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_category_channel_remote_id_unique" ON "marketplace_category" ("channel", "remote_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_category_channel_leaf" ON "marketplace_category" ("channel", "leaf") WHERE deleted_at IS NULL;`
    )

    this.addSql(
      `create table if not exists "marketplace_category_map" ("id" text not null, "channel" text check ("channel" in ('trendyol')) not null, "category_id" text not null, "remote_category_id" integer not null, "attribute_map" jsonb not null, "brand_remote_id" integer null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_category_map_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_category_map_deleted_at" ON "marketplace_category_map" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_category_map_channel_category_id_unique" ON "marketplace_category_map" ("channel", "category_id") WHERE deleted_at IS NULL;`
    )

    this.addSql(
      `create table if not exists "marketplace_channel" ("id" text not null, "channel" text check ("channel" in ('trendyol')) not null, "enabled" boolean not null default false, "catalog_refreshed_at" timestamptz null, "catalog_error" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_channel_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_channel_deleted_at" ON "marketplace_channel" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_channel_channel_unique" ON "marketplace_channel" ("channel") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "marketplace_category" cascade;`)

    this.addSql(`drop table if exists "marketplace_category_map" cascade;`)

    this.addSql(`drop table if exists "marketplace_channel" cascade;`)
  }
}
