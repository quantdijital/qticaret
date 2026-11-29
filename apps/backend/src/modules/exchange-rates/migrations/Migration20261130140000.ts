import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Variants' hand-set international prices (docs/24 §3 D2-1); safe to run twice. */
export class Migration20261130140000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "variant_manual_price" ("id" text not null, "variant_id" text not null, "currency_code" text not null, "amount" integer not null, "updated_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "variant_manual_price_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_variant_manual_price_variant_id_currency_code_unique" ON "variant_manual_price" ("variant_id", "currency_code") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_variant_manual_price_deleted_at" ON "variant_manual_price" ("deleted_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "variant_manual_price" cascade;`)
  }
}
