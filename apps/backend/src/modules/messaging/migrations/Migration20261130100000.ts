import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Customer message words per language (adr/0089, docs/24 E3) for
 * `message_template_text`: every existing row becomes the default
 * language's source row ('tr', approved, no source), so Turkish sends read
 * what they read before; another language's words are a sibling row
 * hanging off it (`source_id`, one per language, deleted with it). The
 * template stays unique among source rows only. Every statement may run
 * again (columns, constraints and indexes guarded).
 *
 * `down` DELETES every language row permanently (they have no meaning
 * without the columns): back the table up before a rollback.
 */
export class Migration20261130100000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "message_template_text" add column if not exists "locale" text not null default 'tr', add column if not exists "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', add column if not exists "source_id" text null;`
    )
    this.addSql(
      `alter table if exists "message_template_text" drop constraint if exists "message_template_text_source_id_foreign";`
    )
    this.addSql(
      `alter table if exists "message_template_text" add constraint "message_template_text_source_id_foreign" foreign key ("source_id") references "message_template_text" ("id") on update cascade on delete cascade;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_message_template_text_source_id" ON "message_template_text" ("source_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_message_template_text_source_id_locale_unique" ON "message_template_text" ("source_id", "locale") WHERE source_id IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(`drop index if exists "IDX_message_template_text_template_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_message_template_text_template_unique" ON "message_template_text" ("template") WHERE source_id IS NULL AND deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    // Permanent: language rows go (see above); guarded for a table without the column
    this.addSql(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'message_template_text' AND column_name = 'source_id') THEN DELETE FROM "message_template_text" WHERE "source_id" IS NOT NULL; END IF; END $$;`
    )
    this.addSql(
      `alter table if exists "message_template_text" drop constraint if exists "message_template_text_source_id_foreign";`
    )
    this.addSql(`drop index if exists "IDX_message_template_text_source_id";`)
    this.addSql(`drop index if exists "IDX_message_template_text_source_id_locale_unique";`)
    this.addSql(`drop index if exists "IDX_message_template_text_template_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_message_template_text_template_unique" ON "message_template_text" ("template") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "message_template_text" drop column if exists "locale", drop column if exists "translation_status", drop column if exists "source_id";`
    )
  }
}
