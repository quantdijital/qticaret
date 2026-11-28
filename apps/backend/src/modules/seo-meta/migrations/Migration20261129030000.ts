import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * SEO fields per language (adr/0089): every existing row becomes the
 * default language's source row ('tr', approved, no source); another
 * language's texts are sibling rows hanging off it. Duplicate checks are
 * per language, so the hash indexes take the language.
 */
export class Migration20261129030000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "seo_meta" add column if not exists "locale" text not null default 'tr', add column if not exists "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', add column if not exists "source_id" text null;`
    )
    this.addSql(
      `alter table if exists "seo_meta" add constraint "seo_meta_source_id_foreign" foreign key ("source_id") references "seo_meta" ("id") on update cascade on delete cascade;`
    )
    this.addSql(`drop index if exists "IDX_seo_meta_entity_type_title_hash";`)
    this.addSql(`drop index if exists "IDX_seo_meta_entity_type_description_hash";`)
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_seo_meta_source_id" ON "seo_meta" ("source_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_seo_meta_entity_type_locale_title_hash" ON "seo_meta" ("entity_type", "locale", "title_hash") WHERE title_hash IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_seo_meta_entity_type_locale_description_hash" ON "seo_meta" ("entity_type", "locale", "description_hash") WHERE description_hash IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_seo_meta_source_id_locale_unique" ON "seo_meta" ("source_id", "locale") WHERE source_id IS NOT NULL AND deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    // Language rows have no link and no meaning without the column: they go
    this.addSql(`delete from "seo_meta" where "source_id" is not null;`)
    this.addSql(
      `alter table if exists "seo_meta" drop constraint if exists "seo_meta_source_id_foreign";`
    )
    this.addSql(`drop index if exists "IDX_seo_meta_source_id";`)
    this.addSql(`drop index if exists "IDX_seo_meta_entity_type_locale_title_hash";`)
    this.addSql(`drop index if exists "IDX_seo_meta_entity_type_locale_description_hash";`)
    this.addSql(`drop index if exists "IDX_seo_meta_source_id_locale_unique";`)
    this.addSql(
      `alter table if exists "seo_meta" drop column if exists "locale", drop column if exists "translation_status", drop column if exists "source_id";`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_seo_meta_entity_type_title_hash" ON "seo_meta" ("entity_type", "title_hash") WHERE title_hash IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_seo_meta_entity_type_description_hash" ON "seo_meta" ("entity_type", "description_hash") WHERE description_hash IS NOT NULL AND deleted_at IS NULL;`
    )
  }
}
