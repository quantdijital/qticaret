import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const LANGUAGE = "source_id IS NOT NULL AND deleted_at IS NULL"

/**
 * An approved legal text in another language is never rewritten (docs/24
 * E1): editing it writes a second row of the same Turkish version and
 * language beside it until approved. The one-row-per-language key becomes
 * one approved row and one being written. Every statement may run again.
 *
 * `down` DELETES the rows being written beside an approved one (the old
 * key allows one row): back the table up before a rollback.
 */
export class Migration20261130090000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`drop index if exists "IDX_legal_document_source_id_locale_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_legal_document_source_id_locale_approved" ON "legal_document" ("source_id", "locale") WHERE ${LANGUAGE} AND translation_status = 'approved';`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_legal_document_source_id_locale_working" ON "legal_document" ("source_id", "locale") WHERE ${LANGUAGE} AND translation_status <> 'approved';`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `DELETE FROM "legal_document" AS working WHERE working.source_id IS NOT NULL AND working.deleted_at IS NULL AND working.translation_status <> 'approved' AND EXISTS (SELECT 1 FROM "legal_document" AS approved WHERE approved.source_id = working.source_id AND approved.locale = working.locale AND approved.translation_status = 'approved' AND approved.deleted_at IS NULL);`
    )
    this.addSql(`drop index if exists "IDX_legal_document_source_id_locale_approved";`)
    this.addSql(`drop index if exists "IDX_legal_document_source_id_locale_working";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_legal_document_source_id_locale_unique" ON "legal_document" ("source_id", "locale") WHERE ${LANGUAGE};`
    )
  }
}
