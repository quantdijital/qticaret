import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * A menu's words in the other storefront languages (adr/0089 Ek C5,
 * menus): one row per menu and language, gone with its menu. The menus
 * and their links are untouched. Re-runnable.
 */
export class Migration20261129200000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "storefront_menu_text" ("id" text not null, "menu_id" text not null, "locale" text not null, "title" text null, "links" jsonb not null, "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', "updated_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "storefront_menu_text_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_storefront_menu_text_menu_id" ON "storefront_menu_text" ("menu_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_storefront_menu_text_deleted_at" ON "storefront_menu_text" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_storefront_menu_text_menu_id_locale_unique" ON "storefront_menu_text" ("menu_id", "locale") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "storefront_menu_text" drop constraint if exists "storefront_menu_text_menu_id_foreign";`
    )
    this.addSql(
      `alter table if exists "storefront_menu_text" add constraint "storefront_menu_text_menu_id_foreign" foreign key ("menu_id") references "storefront_menu" ("id") on update cascade on delete cascade;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "storefront_menu_text" cascade;`)
  }
}
