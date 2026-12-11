import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * adr/0094 Ek 2026-12-11b: the one-step sign-in's handoffs, each redeemed
 * once within a minute of its making; only a keyed hash of it is kept.
 */
export class Migration20261212090000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "staff_app_handoff" ("id" text not null, "handoff_hash" text not null, "user_id" text not null, "auth_identity_id" text not null, "mfa_challenge" jsonb null, "expires_at" timestamptz not null, "used_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "staff_app_handoff_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_app_handoff_deleted_at" ON "staff_app_handoff" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_staff_app_handoff_handoff_hash_unique" ON "staff_app_handoff" ("handoff_hash") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "staff_app_handoff" cascade;`)
  }
}
