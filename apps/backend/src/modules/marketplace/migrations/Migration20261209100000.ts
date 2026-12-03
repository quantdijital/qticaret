import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The product import's review (PR #683): a listing adopted from the
 * marketplace is never sent 0 stock before a stock went once or the shop
 * chose (`marketplace_listing.zero_guard`), and a run the recovery job
 * resumed too often stops (`marketplace_import_run.recoveries`).
 * Additive only.
 */
export class Migration20261209100000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_listing" add column if not exists "zero_guard" boolean not null default false;`
    )
    this.addSql(
      `alter table if exists "marketplace_import_run" add column if not exists "recoveries" integer not null default 0;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "marketplace_listing" drop column if exists "zero_guard";`)
    this.addSql(
      `alter table if exists "marketplace_import_run" drop column if exists "recoveries";`
    )
  }
}
