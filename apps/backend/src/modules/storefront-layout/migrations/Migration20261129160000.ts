import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The design's texts by language (adr/0089 Ek C5): one row per language
 * beside the design, and the texts a publication or a saved look carried
 * (null: none, as every one before). Re-runnable.
 */
export class Migration20261129160000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "storefront_layout_text" ("id" text not null, "locale" text not null, "draft" jsonb not null, "published" jsonb null, "published_at" timestamptz null, "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', "updated_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "storefront_layout_text_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_storefront_layout_text_deleted_at" ON "storefront_layout_text" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_storefront_layout_text_locale_unique" ON "storefront_layout_text" ("locale") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "storefront_layout_revision" add column if not exists "texts" jsonb null;`
    )
    this.addSql(
      `alter table if exists "storefront_design" add column if not exists "texts" jsonb null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "storefront_design" drop column if exists "texts";`)
    this.addSql(`alter table if exists "storefront_layout_revision" drop column if exists "texts";`)
    this.addSql(`drop table if exists "storefront_layout_text" cascade;`)
  }
}
