import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** docs/27 M4: ready-made marketing automations' sends, one per key. */
export class Migration20261130233000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "automation_send" ("id" text not null, "automation" text check ("automation" in ('welcome', 'review_request', 'winback', 'price_drop')) not null, "subject_key" text not null, "period_key" text not null, "recipient_hash" text not null, "customer_id" text null, "source_id" text not null, "facts" jsonb null, "outcome" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "automation_send_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_automation_send_deleted_at" ON "automation_send" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_automation_send_automation_subject_key_period_key_unique" ON "automation_send" ("automation", "subject_key", "period_key") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_automation_send_recipient_hash_created_at" ON "automation_send" ("recipient_hash", "created_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_automation_send_automation_outcome_created_at" ON "automation_send" ("automation", "outcome", "created_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "automation_send" cascade;`)
  }
}
