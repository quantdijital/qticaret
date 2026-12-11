import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * A device's retention counts from its registration, not from its last
 * push (security review B2, PR #731): `registered_at`, set each time the
 * browser registers the subscription; a row from before gets its creation.
 */
export class Migration20261211180000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "staff_push_device" add column if not exists "registered_at" timestamptz null;`
    )
    this.addSql(
      `update "staff_push_device" set "registered_at" = "created_at" where "registered_at" is null;`
    )
    this.addSql(
      `alter table if exists "staff_push_device" alter column "registered_at" set not null;`
    )
    this.addSql(`drop index if exists "IDX_staff_push_device_last_seen_at";`)
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_push_device_registered_at" ON "staff_push_device" ("registered_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_staff_push_device_registered_at";`)
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_push_device_last_seen_at" ON "staff_push_device" ("last_seen_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(`alter table if exists "staff_push_device" drop column if exists "registered_at";`)
  }
}
