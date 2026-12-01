import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * T-P5's orders (docs/entegrasyonlar/pazaryeri-standardi.md §4): the order
 * unique by the marketplace's order number, its packages unique by package
 * id, its lines unique by line id; the channel's sales channel. Additive only.
 */
export class Migration20261203100000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_channel" add column if not exists "sales_channel_id" text null, add column if not exists "state_changed_at" timestamptz null;`
    )

    this.addSql(
      `create table if not exists "marketplace_order" ("id" text not null, "channel" text not null, "market" text not null default 'default', "remote_order_number" text not null, "order_id" text null, "state" text check ("state" in ('awaiting', 'unmatched', 'importing', 'failed', 'open', 'cancelled')) not null default 'open', "currency" text not null, "remote_total" numeric not null, "raw_remote_total" jsonb not null, "remote_status" text not null, "buyer_kind" text check ("buyer_kind" in ('individual', 'corporate')) not null default 'individual', "imported_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_order_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_order_deleted_at" ON "marketplace_order" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_order_channel_market_remote_order_number_unique" ON "marketplace_order" ("channel", "market", "remote_order_number") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_order_order_id" ON "marketplace_order" ("order_id") WHERE deleted_at IS NULL;`
    )

    this.addSql(
      `create table if not exists "marketplace_package" ("id" text not null, "channel" text not null, "market" text not null default 'default', "marketplace_order_id" text not null, "remote_package_id" text not null, "remote_status" text not null, "stage" text not null, "last_pushed_status" text null, "fulfillment_mode" text check ("fulfillment_mode" in ('marketplace_label', 'own_carrier')) null, "fulfillment_id" text null, "ship_by_at" timestamptz null, "cargo_tracking_number" text null, "invoice_link_sent_at" timestamptz null, "superseded_by" text null, "remote_updated_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_package_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_package_deleted_at" ON "marketplace_package" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_package_channel_market_remote_package_id_unique" ON "marketplace_package" ("channel", "market", "remote_package_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_package_marketplace_order_id" ON "marketplace_package" ("marketplace_order_id") WHERE deleted_at IS NULL;`
    )

    this.addSql(
      `create table if not exists "marketplace_order_line" ("id" text not null, "channel" text not null, "market" text not null default 'default', "marketplace_package_id" text not null, "remote_line_id" text not null, "remote_key" text null, "listing_id" text null, "variant_id" text null, "line_item_id" text null, "reservation_ids" jsonb null, "quantity" integer not null, "cancelled_quantity" integer not null default 0, "unit_price" integer not null, "seller_discount" integer not null default 0, "marketplace_discount" integer not null default 0, "commission_amount" integer null, "commission_rate" real null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_order_line_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_order_line_deleted_at" ON "marketplace_order_line" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_order_line_channel_market_remote_line_id_unique" ON "marketplace_order_line" ("channel", "market", "remote_line_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_order_line_line_item_id" ON "marketplace_order_line" ("line_item_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_order_line_marketplace_package_id" ON "marketplace_order_line" ("marketplace_package_id") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "marketplace_order_line" cascade;`)
    this.addSql(`drop table if exists "marketplace_package" cascade;`)
    this.addSql(`drop table if exists "marketplace_order" cascade;`)
    this.addSql(
      `alter table if exists "marketplace_channel" drop column if exists "sales_channel_id", drop column if exists "state_changed_at";`
    )
  }
}
