import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Rows per language (adr/0089, docs/24 C4) for `content_entry`, `landing_page`, `content_term`, `content_author`:
 * every existing row becomes the default language's source row ('tr',
 * approved, no source); another language's texts are sibling rows hanging
 * off it (`source_id`, one per language, deleted with it). Handles and
 * other one-per-shop keys stay unique among source rows only. Every
 * statement may run again (columns, constraints and indexes guarded).
 *
 * `down` DELETES every language row permanently (they have no meaning
 * without the columns): back the tables up before a rollback.
 */
export class Migration20261129040000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "content_entry" add column if not exists "locale" text not null default 'tr', add column if not exists "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', add column if not exists "source_id" text null;`
    )
    this.addSql(
      `alter table if exists "content_entry" drop constraint if exists "content_entry_source_id_foreign";`
    )
    this.addSql(
      `alter table if exists "content_entry" add constraint "content_entry_source_id_foreign" foreign key ("source_id") references "content_entry" ("id") on update cascade on delete cascade;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_content_entry_source_id" ON "content_entry" ("source_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_content_entry_source_id_locale_unique" ON "content_entry" ("source_id", "locale") WHERE source_id IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(`drop index if exists "IDX_content_entry_kind_handle_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_content_entry_kind_handle_unique" ON "content_entry" ("kind", "handle") WHERE source_id IS NULL AND deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "landing_page" add column if not exists "locale" text not null default 'tr', add column if not exists "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', add column if not exists "source_id" text null;`
    )
    this.addSql(
      `alter table if exists "landing_page" drop constraint if exists "landing_page_source_id_foreign";`
    )
    this.addSql(
      `alter table if exists "landing_page" add constraint "landing_page_source_id_foreign" foreign key ("source_id") references "landing_page" ("id") on update cascade on delete cascade;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_landing_page_source_id" ON "landing_page" ("source_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_landing_page_source_id_locale_unique" ON "landing_page" ("source_id", "locale") WHERE source_id IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(`drop index if exists "IDX_landing_page_category_id_handle_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_landing_page_category_id_handle_unique" ON "landing_page" ("category_id", "handle") WHERE source_id IS NULL AND deleted_at IS NULL;`
    )
    this.addSql(
      `drop index if exists "IDX_landing_page_category_id_facet_kind_facet_key_facet_value_unique";`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_landing_page_category_id_facet_kind_facet_key_facet_value_unique" ON "landing_page" ("category_id", "facet_kind", "facet_key", "facet_value") WHERE source_id IS NULL AND deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "content_term" add column if not exists "locale" text not null default 'tr', add column if not exists "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', add column if not exists "source_id" text null;`
    )
    this.addSql(
      `alter table if exists "content_term" drop constraint if exists "content_term_source_id_foreign";`
    )
    this.addSql(
      `alter table if exists "content_term" add constraint "content_term_source_id_foreign" foreign key ("source_id") references "content_term" ("id") on update cascade on delete cascade;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_content_term_source_id" ON "content_term" ("source_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_content_term_source_id_locale_unique" ON "content_term" ("source_id", "locale") WHERE source_id IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(`drop index if exists "IDX_content_term_kind_handle_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_content_term_kind_handle_unique" ON "content_term" ("kind", "handle") WHERE source_id IS NULL AND deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "content_author" add column if not exists "locale" text not null default 'tr', add column if not exists "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', add column if not exists "source_id" text null;`
    )
    this.addSql(
      `alter table if exists "content_author" drop constraint if exists "content_author_source_id_foreign";`
    )
    this.addSql(
      `alter table if exists "content_author" add constraint "content_author_source_id_foreign" foreign key ("source_id") references "content_author" ("id") on update cascade on delete cascade;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_content_author_source_id" ON "content_author" ("source_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_content_author_source_id_locale_unique" ON "content_author" ("source_id", "locale") WHERE source_id IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(`drop index if exists "IDX_content_author_handle_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_content_author_handle_unique" ON "content_author" ("handle") WHERE source_id IS NULL AND deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    // Permanent: language rows go (see above); guarded for a table without the column
    this.addSql(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'content_author' AND column_name = 'source_id') THEN DELETE FROM "content_author" WHERE "source_id" IS NOT NULL; END IF; END $$;`
    )
    this.addSql(
      `alter table if exists "content_author" drop constraint if exists "content_author_source_id_foreign";`
    )
    this.addSql(`drop index if exists "IDX_content_author_source_id";`)
    this.addSql(`drop index if exists "IDX_content_author_source_id_locale_unique";`)
    this.addSql(`drop index if exists "IDX_content_author_handle_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_content_author_handle_unique" ON "content_author" ("handle") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "content_author" drop column if exists "locale", drop column if exists "translation_status", drop column if exists "source_id";`
    )
    this.addSql(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'content_term' AND column_name = 'source_id') THEN DELETE FROM "content_term" WHERE "source_id" IS NOT NULL; END IF; END $$;`
    )
    this.addSql(
      `alter table if exists "content_term" drop constraint if exists "content_term_source_id_foreign";`
    )
    this.addSql(`drop index if exists "IDX_content_term_source_id";`)
    this.addSql(`drop index if exists "IDX_content_term_source_id_locale_unique";`)
    this.addSql(`drop index if exists "IDX_content_term_kind_handle_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_content_term_kind_handle_unique" ON "content_term" ("kind", "handle") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "content_term" drop column if exists "locale", drop column if exists "translation_status", drop column if exists "source_id";`
    )
    this.addSql(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'landing_page' AND column_name = 'source_id') THEN DELETE FROM "landing_page" WHERE "source_id" IS NOT NULL; END IF; END $$;`
    )
    this.addSql(
      `alter table if exists "landing_page" drop constraint if exists "landing_page_source_id_foreign";`
    )
    this.addSql(`drop index if exists "IDX_landing_page_source_id";`)
    this.addSql(`drop index if exists "IDX_landing_page_source_id_locale_unique";`)
    this.addSql(`drop index if exists "IDX_landing_page_category_id_handle_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_landing_page_category_id_handle_unique" ON "landing_page" ("category_id", "handle") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `drop index if exists "IDX_landing_page_category_id_facet_kind_facet_key_facet_value_unique";`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_landing_page_category_id_facet_kind_facet_key_facet_value_unique" ON "landing_page" ("category_id", "facet_kind", "facet_key", "facet_value") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "landing_page" drop column if exists "locale", drop column if exists "translation_status", drop column if exists "source_id";`
    )
    this.addSql(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'content_entry' AND column_name = 'source_id') THEN DELETE FROM "content_entry" WHERE "source_id" IS NOT NULL; END IF; END $$;`
    )
    this.addSql(
      `alter table if exists "content_entry" drop constraint if exists "content_entry_source_id_foreign";`
    )
    this.addSql(`drop index if exists "IDX_content_entry_source_id";`)
    this.addSql(`drop index if exists "IDX_content_entry_source_id_locale_unique";`)
    this.addSql(`drop index if exists "IDX_content_entry_kind_handle_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_content_entry_kind_handle_unique" ON "content_entry" ("kind", "handle") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "content_entry" drop column if exists "locale", drop column if exists "translation_status", drop column if exists "source_id";`
    )
  }
}
