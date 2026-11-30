import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** docs/27 M1: the e-mail outbox in front of the control plane's relay. */
export class Migration20261130151000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "email_outbox" ("id" text not null, "idempotency_key" text not null, "stream" text check ("stream" in ('transactional', 'marketing')) not null, "status" text check ("status" in ('pending', 'sent', 'failed')) not null, "payload_encrypted" text null, "attempts" integer not null default 0, "next_attempt_at" timestamptz not null, "last_error" text null, "message_id" text null, "settled_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "email_outbox_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_outbox_deleted_at" ON "email_outbox" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_outbox_idempotency_key_unique" ON "email_outbox" ("idempotency_key") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_outbox_status_next_attempt_at" ON "email_outbox" ("status", "next_attempt_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "email_outbox" cascade;`)
  }
}
