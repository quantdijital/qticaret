import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * adr/0094 Ek 2026-12-11: platform staff's push devices (the shop's
 * `staff_push_device`, its two migrations in one): the subscription sealed,
 * found by its address's keyed hash; the retention counts from
 * `registered_at`.
 */
export class Migration20261211200000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "cp_push_device" ("id" text not null, "user_id" text not null, "endpoint_hash" text not null, "sealed" text not null, "label" text not null, "groups" jsonb not null, "last_seen_at" timestamptz not null, "registered_at" timestamptz not null, "failure_count" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "cp_push_device_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cp_push_device_deleted_at" ON "cp_push_device" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_cp_push_device_endpoint_hash_unique" ON "cp_push_device" ("endpoint_hash") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cp_push_device_user_id" ON "cp_push_device" ("user_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cp_push_device_registered_at" ON "cp_push_device" ("registered_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "cp_push_device" cascade;`)
  }
}
