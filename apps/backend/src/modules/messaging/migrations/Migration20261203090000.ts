import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The summary e-mail (Özet e-postası): each staff member's own word on it
 * and the periods it last went for, one row per user. No address and
 * nothing of a customer. May run again.
 */
export class Migration20261203090000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "staff_summary_pref" ("id" text not null, "user_id" text not null, "subscribed" boolean null, "locale" text not null default 'tr', "last_daily" text null, "last_weekly" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "staff_summary_pref_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_summary_pref_deleted_at" ON "staff_summary_pref" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_staff_summary_pref_user_id_unique" ON "staff_summary_pref" ("user_id") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "staff_summary_pref" cascade;`)
  }
}
