import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * A migrated review's old platform recorded its author bought the product
 * (F14): expand only, false for every row there is, so a version without
 * it keeps running (adr/0091).
 */
export class Migration20261202140000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "product_review" add column if not exists "source_verified" boolean not null default false;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "product_review" drop column if exists "source_verified";`)
  }
}
