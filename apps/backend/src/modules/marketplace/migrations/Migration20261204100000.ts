import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * T-P7a's package status and carrier (docs/entegrasyonlar/pazaryeri-
 * standardi.md §4): the marketplace's carrier as read, the push queue on
 * the package (the step wanted, the invoice and tracking numbers it needs,
 * attempts, the next try, the last error) and the stored label's mark.
 * Additive only.
 */
export class Migration20261204100000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_package" add column if not exists "carrier_name" text null, add column if not exists "push_target" text null, add column if not exists "invoice_number" text null, add column if not exists "own_tracking_number" text null, add column if not exists "push_attempts" integer not null default 0, add column if not exists "push_retry_after" timestamptz null, add column if not exists "push_error" text null, add column if not exists "label_stored_at" timestamptz null;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_package_channel_push_target" ON "marketplace_package" ("channel", "push_target") WHERE push_target IS NOT NULL AND deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_marketplace_package_channel_push_target";`)
    this.addSql(
      `alter table if exists "marketplace_package" drop column if exists "carrier_name", drop column if exists "push_target", drop column if exists "invoice_number", drop column if exists "own_tracking_number", drop column if exists "push_attempts", drop column if exists "push_retry_after", drop column if exists "push_error", drop column if exists "label_stored_at";`
    )
  }
}
