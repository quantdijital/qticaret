import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The storefront language a stock alert was asked in (docs/24 E3), for its
 * e-mails; every existing alert is Turkish, as its e-mails were. May run again.
 */
export class Migration20261130100100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "stock_alert" add column if not exists "locale" text not null default 'tr';`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "stock_alert" drop column if exists "locale";`)
  }
}
