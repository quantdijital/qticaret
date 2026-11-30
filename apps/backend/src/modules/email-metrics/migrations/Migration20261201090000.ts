import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * docs/27 M5: marketing e-mail measurement. `email_metric` (one row per
 * campaign, or per automation and month) and `email_metric_mark` (the
 * slots the distinct estimate counts) are this migration's own tables,
 * not data models: they are only ever added to and read with single
 * statements (modules/email-metrics/service.ts). `email_engagement` is the
 * opt-in person-level row (models/email-engagement.ts).
 */
export class Migration20261201090000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "email_metric" ("key" text not null, "source" text check ("source" in ('campaign', 'automation')) not null, "ref" text not null, "period" text null, "sent" bigint not null default 0, "opens" bigint not null default 0, "clicks" bigint not null default 0, "open_marks" integer not null default 0, "click_marks" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), constraint "email_metric_pkey" primary key ("key"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_metric_source_ref" ON "email_metric" ("source", "ref");`
    )
    this.addSql(
      `create table if not exists "email_metric_mark" ("key" text not null, "kind" text check ("kind" in ('open', 'click')) not null, "slot" integer not null, "created_at" timestamptz not null default now(), constraint "email_metric_mark_pkey" primary key ("key", "kind", "slot"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_metric_mark_created_at" ON "email_metric_mark" ("created_at");`
    )
    this.addSql(
      `create table if not exists "email_engagement" ("id" text not null, "metric_key" text not null, "recipient_hash" text not null, "kind" text check ("kind" in ('open', 'click')) not null, "count" integer not null default 1, "first_at" timestamptz not null, "last_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "email_engagement_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_engagement_deleted_at" ON "email_engagement" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_engagement_metric_key_recipient_hash_kind_unique" ON "email_engagement" ("metric_key", "recipient_hash", "kind") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_engagement_recipient_hash" ON "email_engagement" ("recipient_hash") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_engagement_first_at" ON "email_engagement" ("first_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "email_engagement" cascade;`)
    this.addSql(`drop table if exists "email_metric_mark" cascade;`)
    this.addSql(`drop table if exists "email_metric" cascade;`)
  }
}
