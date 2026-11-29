import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Rows per language (adr/0089, docs/24 C4) for `brand`:
 * every existing row becomes the default language's source row ('tr',
 * approved, no source); another language's texts are sibling rows hanging
 * off it (`source_id`, one per language, deleted with it). Handles and
 * other one-per-shop keys stay unique among source rows only. Every
 * statement may run again (columns, constraints and indexes guarded).
 *
 * `down` DELETES every language row permanently (they have no meaning
 * without the columns): back the tables up before a rollback.
 */
export class Migration20261129040100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "brand" add column if not exists "locale" text not null default 'tr', add column if not exists "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', add column if not exists "source_id" text null;`
    )
    this.addSql(
      `alter table if exists "brand" drop constraint if exists "brand_source_id_foreign";`
    )
    this.addSql(
      `alter table if exists "brand" add constraint "brand_source_id_foreign" foreign key ("source_id") references "brand" ("id") on update cascade on delete cascade;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_brand_source_id" ON "brand" ("source_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_brand_source_id_locale_unique" ON "brand" ("source_id", "locale") WHERE source_id IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(`drop index if exists "IDX_brand_handle_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_brand_handle_unique" ON "brand" ("handle") WHERE source_id IS NULL AND deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    // Permanent: language rows go (see above); guarded for a table without the column
    this.addSql(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'brand' AND column_name = 'source_id') THEN DELETE FROM "brand" WHERE "source_id" IS NOT NULL; END IF; END $$;`
    )
    this.addSql(
      `alter table if exists "brand" drop constraint if exists "brand_source_id_foreign";`
    )
    this.addSql(`drop index if exists "IDX_brand_source_id";`)
    this.addSql(`drop index if exists "IDX_brand_source_id_locale_unique";`)
    this.addSql(`drop index if exists "IDX_brand_handle_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_brand_handle_unique" ON "brand" ("handle") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "brand" drop column if exists "locale", drop column if exists "translation_status", drop column if exists "source_id";`
    )
  }
}
