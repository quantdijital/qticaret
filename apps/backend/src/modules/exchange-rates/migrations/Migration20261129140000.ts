import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** A rate past the daily guard kept as rejected (security review M2); safe to run twice. */
export class Migration20261129140000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "exchange_rate" add column if not exists "rejected_at" timestamptz null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "exchange_rate" drop column if exists "rejected_at";`)
  }
}
