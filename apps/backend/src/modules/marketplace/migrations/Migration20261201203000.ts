import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * S1's shared core (docs/entegrasyonlar/pazaryeri-standardi.md §4): the
 * channel's state, its bound instance, the 401/403 streak and the order
 * window; the issue list; each kind's last sync. Additive only: every
 * channel row already stored reads as `active` and not yet bound.
 */
export class Migration20261201203000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_channel" add column if not exists "state" text check ("state" in ('active', 'paused', 'paused_zero', 'suspended_auth', 'suspended_plan')) not null default 'active', add column if not exists "bound_instance" text null, add column if not exists "webhook_id" text null, add column if not exists "last_order_poll_at" timestamptz null, add column if not exists "last_order_window_end" timestamptz null, add column if not exists "auth_failures" integer not null default 0, add column if not exists "auth_failing_since" timestamptz null, add column if not exists "auth_checked_at" timestamptz null;`
    )

    this.addSql(
      `create table if not exists "marketplace_issue" ("id" text not null, "channel" text not null, "market" text not null default 'default', "subject_type" text check ("subject_type" in ('listing', 'order', 'package', 'account', 'job')) not null, "subject_id" text not null, "code" text not null, "trigger_type" text not null, "remote_code" text null, "text" text not null, "field" text null, "transient" boolean not null default false, "attempts" integer not null default 1, "first_seen_at" timestamptz not null, "last_seen_at" timestamptz not null, "resolved_at" timestamptz null, "notified_group_key" text null, "digested_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_issue_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_issue_deleted_at" ON "marketplace_issue" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_issue_channel_market_subject_type_subject_id_code_unique" ON "marketplace_issue" ("channel", "market", "subject_type", "subject_id", "code") WHERE resolved_at IS NULL AND deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_issue_channel_market_last_seen_at" ON "marketplace_issue" ("channel", "market", "last_seen_at") WHERE deleted_at IS NULL;`
    )

    this.addSql(
      `create table if not exists "marketplace_sync_run" ("id" text not null, "channel" text not null, "market" text not null default 'default', "kind" text not null, "interval_minutes" integer not null, "last_started_at" timestamptz null, "last_success_at" timestamptz null, "last_failure_at" timestamptz null, "last_error" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_sync_run_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_sync_run_deleted_at" ON "marketplace_sync_run" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_sync_run_channel_market_kind_unique" ON "marketplace_sync_run" ("channel", "market", "kind") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "marketplace_sync_run" cascade;`)
    this.addSql(`drop table if exists "marketplace_issue" cascade;`)
    this.addSql(
      `alter table if exists "marketplace_channel" drop column if exists "state", drop column if exists "bound_instance", drop column if exists "webhook_id", drop column if exists "last_order_poll_at", drop column if exists "last_order_window_end", drop column if exists "auth_failures", drop column if exists "auth_failing_since", drop column if exists "auth_checked_at";`
    )
  }
}
