import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Exchange rates, price runs and cart rate locks (docs/24 §3 D1-2); safe to run twice. */
export class Migration20261129120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "exchange_rate" ("id" text not null, "source" text not null, "currency_code" text not null, "rate_date" text not null, "forex_buying" text not null, "forex_selling" text not null, "fetched_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "exchange_rate_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_exchange_rate_source_currency_code_rate_date_unique" ON "exchange_rate" ("source", "currency_code", "rate_date") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_exchange_rate_deleted_at" ON "exchange_rate" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `create table if not exists "exchange_price_run" ("id" text not null, "currency_code" text not null, "source" text not null, "rate_date" text not null, "rate_type" text not null, "rate" text not null, "margin_percent" text not null, "rounding" text not null, "variant_count" integer not null default 0, "applied_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "exchange_price_run_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_exchange_price_run_currency_code_applied_at" ON "exchange_price_run" ("currency_code", "applied_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_exchange_price_run_deleted_at" ON "exchange_price_run" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `create table if not exists "cart_rate_lock" ("id" text not null, "cart_id" text not null, "run_id" text not null, "currency_code" text not null, "locked_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "cart_rate_lock_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_cart_rate_lock_cart_id_unique" ON "cart_rate_lock" ("cart_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cart_rate_lock_deleted_at" ON "cart_rate_lock" ("deleted_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "exchange_rate" cascade;`)
    this.addSql(`drop table if exists "exchange_price_run" cascade;`)
    this.addSql(`drop table if exists "cart_rate_lock" cascade;`)
  }
}
