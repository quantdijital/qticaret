import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * "Mağaza notları" (adr/0093 Ek 2026-12-06): the shop's short notes the
 * chat and the side assistant read. Staff ids only beside the text; no
 * personal data. Additive; may run again.
 */
export class Migration20261206090000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "ai_shop_note" ("id" text not null, "text" text not null, "source" text not null, "created_by" text null, "updated_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "ai_shop_note_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_shop_note_deleted_at" ON "ai_shop_note" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_shop_note_created_at" ON "ai_shop_note" ("created_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "ai_shop_note" cascade;`)
  }
}
