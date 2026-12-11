import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261211120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "staff_push_device" ("id" text not null, "user_id" text not null, "kind" text check ("kind" in ('web', 'fcm')) not null default 'web', "endpoint_hash" text not null, "sealed" text not null, "label" text not null, "groups" jsonb not null, "last_seen_at" timestamptz not null, "failure_count" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "staff_push_device_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_push_device_deleted_at" ON "staff_push_device" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_staff_push_device_endpoint_hash_unique" ON "staff_push_device" ("endpoint_hash") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_push_device_user_id" ON "staff_push_device" ("user_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_push_device_last_seen_at" ON "staff_push_device" ("last_seen_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "staff_push_device" cascade;`)
  }
}
