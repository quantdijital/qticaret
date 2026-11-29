import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const SOURCE = "source_id IS NULL AND deleted_at IS NULL"

/**
 * Legal texts per language (docs/24 E1, adr/0089 §1) for `legal_document`:
 * every existing row becomes the Turkish source row ('tr', approved, no
 * source); another language's text is a sibling row of one Turkish version
 * (`source_id`, one per language, deleted with it). The one-per-kind keys
 * (version number, one draft, one published) hold among source rows only.
 * An order's kept copy names its language (`legal_order_copy.locale`,
 * 'tr' for every copy before). Every statement may run again.
 *
 * `down` DELETES every language row permanently (they have no meaning
 * without the columns): back the table up before a rollback.
 */
export class Migration20261129233000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "legal_document" add column if not exists "locale" text not null default 'tr', add column if not exists "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', add column if not exists "source_id" text null;`
    )
    this.addSql(
      `alter table if exists "legal_document" drop constraint if exists "legal_document_source_id_foreign";`
    )
    this.addSql(
      `alter table if exists "legal_document" add constraint "legal_document_source_id_foreign" foreign key ("source_id") references "legal_document" ("id") on update cascade on delete cascade;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_legal_document_source_id" ON "legal_document" ("source_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_legal_document_source_id_locale_unique" ON "legal_document" ("source_id", "locale") WHERE source_id IS NOT NULL AND deleted_at IS NULL;`
    )
    // The one-per-kind keys narrowed to source rows: dropped and made again
    this.addSql(`drop index if exists "IDX_legal_document_kind_version_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_legal_document_kind_version_unique" ON "legal_document" ("kind", "version") WHERE ${SOURCE};`
    )
    this.addSql(`drop index if exists "IDX_legal_document_one_draft";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_legal_document_one_draft" ON "legal_document" ("kind") WHERE status = 'draft' AND ${SOURCE};`
    )
    this.addSql(`drop index if exists "IDX_legal_document_one_published";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_legal_document_one_published" ON "legal_document" ("kind") WHERE status = 'published' AND ${SOURCE};`
    )
    this.addSql(
      `alter table if exists "legal_order_copy" add column if not exists "locale" text not null default 'tr';`
    )
  }

  override async down(): Promise<void> {
    // Permanent: language rows go (see above); guarded for a table without the column
    this.addSql(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'legal_document' AND column_name = 'source_id') THEN DELETE FROM "legal_document" WHERE "source_id" IS NOT NULL; END IF; END $$;`
    )
    this.addSql(
      `alter table if exists "legal_document" drop constraint if exists "legal_document_source_id_foreign";`
    )
    this.addSql(`drop index if exists "IDX_legal_document_source_id";`)
    this.addSql(`drop index if exists "IDX_legal_document_source_id_locale_unique";`)
    this.addSql(`drop index if exists "IDX_legal_document_kind_version_unique";`)
    this.addSql(`drop index if exists "IDX_legal_document_one_draft";`)
    this.addSql(`drop index if exists "IDX_legal_document_one_published";`)
    this.addSql(
      `alter table if exists "legal_document" drop column if exists "locale", drop column if exists "translation_status", drop column if exists "source_id";`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_legal_document_kind_version_unique" ON "legal_document" ("kind", "version") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_legal_document_one_draft" ON "legal_document" ("kind") WHERE status = 'draft' AND deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_legal_document_one_published" ON "legal_document" ("kind") WHERE status = 'published' AND deleted_at IS NULL;`
    )
    this.addSql(`alter table if exists "legal_order_copy" drop column if exists "locale";`)
  }
}
