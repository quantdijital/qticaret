import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The product import keeps the marketplace's own sale and struck-through
 * price on an adopted listing for a while (PR #690 review C1/O1):
 * `marketplace_listing.marketplace_prices`, beside — never inside —
 * `price_override`, so an older reader of the override is unaffected.
 * Additive only.
 */
export class Migration20261210100000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_listing" add column if not exists "marketplace_prices" jsonb null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_listing" drop column if exists "marketplace_prices";`
    )
  }
}
