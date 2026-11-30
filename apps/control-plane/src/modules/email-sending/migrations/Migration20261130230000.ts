import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const TIMES = `"created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null`

/** docs/27 M6: free forwarding (settings, sealed targets, routes, forwarded ids, day counters). */
export class Migration20261130230000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "email_forwarding" ("id" text not null, "tenant_id" text not null, "enabled" boolean not null default false, "catch_all_target_id" text null, "mx_state" text check ("mx_state" in ('ours', 'missing', 'other', 'unknown')) not null default 'unknown', "mx_checked_at" timestamptz null, ${TIMES}, constraint "email_forwarding_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_forwarding_deleted_at" ON "email_forwarding" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_forwarding_tenant_id_unique" ON "email_forwarding" ("tenant_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `create table if not exists "email_forward_target" ("id" text not null, "tenant_id" text not null, "address_sealed" text not null, "address_hash" text not null, "status" text check ("status" in ('pending', 'verified')) not null default 'pending', "code_hash" text null, "code_expires_at" timestamptz null, "code_sent_at" timestamptz null, "code_attempts" integer not null default 0, "verified_at" timestamptz null, ${TIMES}, constraint "email_forward_target_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_forward_target_deleted_at" ON "email_forward_target" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_forward_target_tenant_id_address_hash_unique" ON "email_forward_target" ("tenant_id", "address_hash") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `create table if not exists "email_forward_route" ("id" text not null, "tenant_id" text not null, "local_part" text not null, "target_id" text not null, ${TIMES}, constraint "email_forward_route_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_forward_route_deleted_at" ON "email_forward_route" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_forward_route_tenant_id_local_part_unique" ON "email_forward_route" ("tenant_id", "local_part") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `create table if not exists "email_forward_message" ("id" text not null, "tenant_id" text not null, "inbound_id" text not null, "target_id" text not null, "day" text not null, "ses_message_id" text null, ${TIMES}, constraint "email_forward_message_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_forward_message_deleted_at" ON "email_forward_message" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_forward_message_inbound_id_target_id_unique" ON "email_forward_message" ("inbound_id", "target_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_forward_message_tenant_id_day" ON "email_forward_message" ("tenant_id", "day") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `create table if not exists "email_forward_counter" ("id" text not null, "tenant_id" text not null, "scope" text not null, "day" text not null, "count" integer not null default 0, ${TIMES}, constraint "email_forward_counter_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_forward_counter_deleted_at" ON "email_forward_counter" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_forward_counter_tenant_id_scope_day_unique" ON "email_forward_counter" ("tenant_id", "scope", "day") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "email_forward_counter" cascade;`)
    this.addSql(`drop table if exists "email_forward_message" cascade;`)
    this.addSql(`drop table if exists "email_forward_route" cascade;`)
    this.addSql(`drop table if exists "email_forward_target" cascade;`)
    this.addSql(`drop table if exists "email_forwarding" cascade;`)
  }
}
