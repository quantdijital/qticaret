import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const COMMON = `"created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null`

/** docs/27 M7: the shops' mailbox domains, their mailboxes and their requests for more. */
export class Migration20261201090100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "mailbox_domain" ("id" text not null, "tenant_id" text not null, "domain" text not null, "provider" text not null, "mx_state" text check ("mx_state" in ('ours', 'forwarding', 'missing', 'other', 'unknown')) not null default 'unknown', "mx_checked_at" timestamptz null, ${COMMON}, constraint "mailbox_domain_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_mailbox_domain_deleted_at" ON "mailbox_domain" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_mailbox_domain_tenant_id_unique" ON "mailbox_domain" ("tenant_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_mailbox_domain_domain_unique" ON "mailbox_domain" ("domain") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `create table if not exists "mailbox_account" ("id" text not null, "tenant_id" text not null, "domain" text not null, "local_part" text not null, "status" text check ("status" in ('creating', 'active', 'suspended')) not null default 'creating', "quota_mb" integer not null, "sends_per_hour" integer not null, ${COMMON}, constraint "mailbox_account_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_mailbox_account_deleted_at" ON "mailbox_account" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_mailbox_account_domain_local_part_unique" ON "mailbox_account" ("domain", "local_part") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_mailbox_account_tenant_id" ON "mailbox_account" ("tenant_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `create table if not exists "mailbox_order" ("id" text not null, "tenant_id" text not null, "count" integer not null check ("count" between 1 and 10), "unit_price" integer not null check ("unit_price" >= 0), "currency" text not null, "status" text check ("status" in ('pending', 'paid', 'cancelled')) not null default 'pending', "method" text check ("method" in ('bank_transfer', 'card_manual', 'other')) null, "reference" text null, "requested_by" text null, "decided_by" text null, "requested_at" timestamptz not null, "decided_at" timestamptz null, ${COMMON}, constraint "mailbox_order_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_mailbox_order_deleted_at" ON "mailbox_order" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_mailbox_order_tenant_id_unique" ON "mailbox_order" ("tenant_id") WHERE status = 'pending' AND deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_mailbox_order_tenant_id_status" ON "mailbox_order" ("tenant_id", "status") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_mailbox_order_status_requested_at" ON "mailbox_order" ("status", "requested_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "mailbox_order" cascade;`)
    this.addSql(`drop table if exists "mailbox_account" cascade;`)
    this.addSql(`drop table if exists "mailbox_domain" cascade;`)
  }
}
