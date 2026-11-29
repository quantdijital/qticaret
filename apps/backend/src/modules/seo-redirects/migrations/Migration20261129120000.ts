import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The 404 log keeps the storefront language a path was asked in (docs/24
 * §3 B-4): `/x` not found in English is not `/x` not found in Turkish.
 * Every row so far is Turkish, the only language served, so the column's
 * default fills them; a path is unique per language from here on.
 */
export class Migration20261129120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "seo_not_found" add column if not exists "locale" text not null default 'tr';`
    )
    this.addSql(`drop index if exists "IDX_seo_not_found_path_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_seo_not_found_locale_path_unique" ON "seo_not_found" ("locale", "path") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    // Another language's rows would collide with Turkish ones on `path` alone
    this.addSql(`delete from "seo_not_found" where "locale" <> 'tr';`)
    this.addSql(`drop index if exists "IDX_seo_not_found_locale_path_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_seo_not_found_path_unique" ON "seo_not_found" ("path") WHERE deleted_at IS NULL;`
    )
    this.addSql(`alter table if exists "seo_not_found" drop column if exists "locale";`)
  }
}
