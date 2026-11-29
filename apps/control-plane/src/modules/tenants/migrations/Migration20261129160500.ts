import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** F16.11: a shop's closing, the end of its retention window and its permanent deletion. */
export class Migration20261129160500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "tenant" add column if not exists "closed_at" timestamptz null, add column if not exists "retain_until" timestamptz null, add column if not exists "purged_at" timestamptz null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "tenant" drop column if exists "closed_at", drop column if exists "retain_until", drop column if exists "purged_at";`
    )
  }
}
