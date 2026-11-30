import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** adr/0090, docs/27 M1: the e-mail relay's senders, suppressions and messages. */
export class Migration20261130120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "email_sender" ("id" text not null, "tenant_id" text not null, "domain" text not null, "ses_tenant_name" text not null, "status" text check ("status" in ('pending_dns', 'verified', 'paused', 'failed')) not null, "dns_records" jsonb not null, "paused_cause" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "email_sender_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_sender_deleted_at" ON "email_sender" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_sender_tenant_id_unique" ON "email_sender" ("tenant_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_sender_domain_unique" ON "email_sender" ("domain") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_sender_ses_tenant_name_unique" ON "email_sender" ("ses_tenant_name") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `create table if not exists "email_suppression" ("id" text not null, "tenant_id" text not null, "address_hash" text not null, "reason" text check ("reason" in ('bounce', 'complaint')) not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "email_suppression_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_suppression_deleted_at" ON "email_suppression" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_suppression_tenant_id_address_hash_unique" ON "email_suppression" ("tenant_id", "address_hash") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `create table if not exists "email_relay_message" ("id" text not null, "tenant_id" text not null, "idempotency_key" text not null, "stream" text check ("stream" in ('transactional', 'marketing')) not null, "day" text not null, "ses_message_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "email_relay_message_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_relay_message_deleted_at" ON "email_relay_message" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_relay_message_tenant_id_idempotency_key_unique" ON "email_relay_message" ("tenant_id", "idempotency_key") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_relay_message_tenant_id_day" ON "email_relay_message" ("tenant_id", "day") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "email_relay_message" cascade;`)
    this.addSql(`drop table if exists "email_suppression" cascade;`)
    this.addSql(`drop table if exists "email_sender" cascade;`)
  }
}
