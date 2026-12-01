import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * PR #644 review (C1-2, low): an order import that keeps failing is counted
 * and waits before it is taken again; past 10 attempts the runs stop trying
 * by themselves. Additive only.
 */
export class Migration20261203100500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_order" add column if not exists "import_attempts" integer not null default 0, add column if not exists "retry_after" timestamptz null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_order" drop column if exists "import_attempts", drop column if exists "retry_after";`
    )
  }
}
