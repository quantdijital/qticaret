import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261211031500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "staff_app_session" ("id" text not null, "user_id" text not null, "auth_identity_id" text not null, "refresh_hash" text not null, "previous_hash" text null, "device_label" text null, "mfa_enabled" boolean not null default false, "mfa_completed_at" timestamptz null, "last_used_at" timestamptz not null, "expires_at" timestamptz not null, "revoked_at" timestamptz null, "revoked_reason" text check ("revoked_reason" in ('logout', 'password_change', 'end_others', 'staff_removed', 'reuse')) null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "staff_app_session_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_app_session_deleted_at" ON "staff_app_session" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_app_session_user_id" ON "staff_app_session" ("user_id") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "staff_app_session" cascade;`)
  }
}
