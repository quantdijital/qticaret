import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The old-order archive's long form (adr/0042 §4): expand-only, every new
 * column nullable, existing rows keep the short form. Rows erased before
 * `erased_at` existed are marked by their erased e-mail. Erased persons'
 * e-mails are kept as keyed digests (`migration_erased_contact`).
 */
export class Migration20261204143000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "legacy_order" add column if not exists "status_code" text check ("status_code" in ('pending_payment', 'processing', 'on_hold', 'completed', 'cancelled', 'refunded', 'failed', 'other')) null, add column if not exists "source_status" text null, add column if not exists "subtotal" numeric null, add column if not exists "discount_total" numeric null, add column if not exists "shipping_total" numeric null, add column if not exists "fee_total" numeric null, add column if not exists "tax_total" numeric null, add column if not exists "refunded_total" numeric null, add column if not exists "prices_include_tax" boolean null, add column if not exists "payment_method" text null, add column if not exists "shipping_method" text null, add column if not exists "customer_note" text null, add column if not exists "paid_at" timestamptz null, add column if not exists "completed_at" timestamptz null, add column if not exists "source_modified_at" timestamptz null, add column if not exists "erased_at" timestamptz null, add column if not exists "detail" jsonb null, add column if not exists "raw_subtotal" jsonb null, add column if not exists "raw_discount_total" jsonb null, add column if not exists "raw_shipping_total" jsonb null, add column if not exists "raw_fee_total" jsonb null, add column if not exists "raw_tax_total" jsonb null, add column if not exists "raw_refunded_total" jsonb null;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_legacy_order_customer_id_placed_at" ON "legacy_order" ("customer_id", "placed_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `update "legacy_order" set "erased_at" = "updated_at" where "erased_at" is null and "email" like 'anonim-%@kvkk.invalid';`
    )
    this.addSql(
      `create table if not exists "migration_erased_contact" ("id" text not null, "digest" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "migration_erased_contact_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_migration_erased_contact_deleted_at" ON "migration_erased_contact" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_migration_erased_contact_digest_unique" ON "migration_erased_contact" ("digest") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "migration_erased_contact" cascade;`)
    this.addSql(`drop index if exists "IDX_legacy_order_customer_id_placed_at";`)
    this.addSql(
      `alter table if exists "legacy_order" drop column if exists "status_code", drop column if exists "source_status", drop column if exists "subtotal", drop column if exists "discount_total", drop column if exists "shipping_total", drop column if exists "fee_total", drop column if exists "tax_total", drop column if exists "refunded_total", drop column if exists "prices_include_tax", drop column if exists "payment_method", drop column if exists "shipping_method", drop column if exists "customer_note", drop column if exists "paid_at", drop column if exists "completed_at", drop column if exists "source_modified_at", drop column if exists "erased_at", drop column if exists "detail", drop column if exists "raw_subtotal", drop column if exists "raw_discount_total", drop column if exists "raw_shipping_total", drop column if exists "raw_fee_total", drop column if exists "raw_tax_total", drop column if exists "raw_refunded_total";`
    )
  }
}
