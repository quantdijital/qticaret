import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The product import (adr/0092 Ek 2026-12-03): `marketplace_import_run`
 * (one active run a channel: a partial unique index) and
 * `marketplace_import_item` (one remote product a run), and `import` as an
 * issue's subject (a failed or waiting item in the Issues tab). Additive.
 */
export class Migration20261208100000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "marketplace_import_run" ("id" text not null, "channel" text not null, "market" text not null default 'default', "status" text check ("status" in ('queued', 'scanning', 'ready', 'importing', 'done', 'failed', 'cancelled')) not null default 'queued', "include_archived" boolean not null default false, "options" jsonb null, "scanned_pages" integer not null default 0, "scanned_rows" integer not null default 0, "skipped_rows" integer not null default 0, "truncated" boolean not null default false, "requested_by" text null, "job_id" text null, "heartbeat_at" timestamptz null, "started_at" timestamptz null, "scanned_at" timestamptz null, "import_started_at" timestamptz null, "finished_at" timestamptz null, "cancel_requested" boolean not null default false, "last_error" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_import_run_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_import_run_deleted_at" ON "marketplace_import_run" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_import_run_channel_market_created_at" ON "marketplace_import_run" ("channel", "market", "created_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_import_run_channel_market_unique" ON "marketplace_import_run" ("channel", "market") WHERE status IN ('queued', 'scanning', 'importing') AND deleted_at IS NULL;`
    )
    this.addSql(
      `create table if not exists "marketplace_import_item" ("id" text not null, "run_id" text not null, "channel" text not null, "market" text not null default 'default', "remote_key" text not null, "title" text not null, "brand" text null, "category_path" text null, "image_url" text null, "image_count" integer not null default 0, "remote_state" text not null, "variant_count" integer not null, "payload" jsonb not null, "variants" jsonb not null, "search" text not null, "decision" text check ("decision" in ('create', 'link', 'skip', 'conflict')) not null, "reason_code" text not null, "action" text check ("action" in ('create', 'link', 'skip')) null, "target_product_id" text null, "status" text check ("status" in ('pending', 'done', 'failed', 'skipped')) not null default 'pending', "product_id" text null, "error_code" text null, "warnings" jsonb null, "attempts" integer not null default 0, "claimed_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_import_item_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_import_item_deleted_at" ON "marketplace_import_item" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_import_item_run_id_remote_key_unique" ON "marketplace_import_item" ("run_id", "remote_key") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_import_item_run_id_decision" ON "marketplace_import_item" ("run_id", "decision") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_import_item_run_id_status" ON "marketplace_import_item" ("run_id", "status") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "marketplace_issue" drop constraint if exists "marketplace_issue_subject_type_check";`
    )
    this.addSql(
      `alter table if exists "marketplace_issue" add constraint "marketplace_issue_subject_type_check" check ("subject_type" in ('listing', 'order', 'package', 'account', 'job', 'question', 'import'));`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "marketplace_import_run" cascade;`)
    this.addSql(`drop table if exists "marketplace_import_item" cascade;`)
    this.addSql(`delete from "marketplace_issue" where "subject_type" = 'import';`)
    this.addSql(
      `alter table if exists "marketplace_issue" drop constraint if exists "marketplace_issue_subject_type_check";`
    )
    this.addSql(
      `alter table if exists "marketplace_issue" add constraint "marketplace_issue_subject_type_check" check ("subject_type" in ('listing', 'order', 'package', 'account', 'job', 'question'));`
    )
  }
}
