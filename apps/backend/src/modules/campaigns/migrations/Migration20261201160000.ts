import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * A campaign's content per language (docs/27 M3, adr/0089): the e-mail's
 * subject, preview line and body in each storefront language
 * (`translations`), what a recipient whose language has none gets
 * (`untranslated`: `skip`, or `source` for the Turkish), and each
 * recipient's language as fixed when the campaign first sends (`locale`).
 * Campaigns written before keep sending as they did: Turkish to everyone
 * (`source`); a new one leaves out those its languages do not reach.
 */
export class Migration20261201160000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "bulk_message" add column if not exists "translations" jsonb null, add column if not exists "untranslated" text check ("untranslated" in ('skip', 'source')) not null default 'source';`
    )
    this.addSql(
      `alter table if exists "bulk_message" alter column "untranslated" set default 'skip';`
    )
    this.addSql(
      `alter table if exists "bulk_message_recipient" add column if not exists "locale" text not null default 'tr';`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "bulk_message" drop column if exists "translations", drop column if exists "untranslated";`
    )
    this.addSql(`alter table if exists "bulk_message_recipient" drop column if exists "locale";`)
  }
}
