import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * T-P8 (docs/entegrasyonlar/pazaryeri-standardi.md §4): the marketplace's
 * claims (`marketplace_claim`) and the shop's cancel waiting on a package
 * (`cancel_request` and its attempts). Additive only.
 */
export class Migration20261206100000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_package" add column if not exists "cancel_request" jsonb null, add column if not exists "cancel_attempts" integer not null default 0, add column if not exists "cancel_retry_after" timestamptz null, add column if not exists "cancel_error" text null;`
    )
    this.addSql(
      `create table if not exists "marketplace_claim" ("id" text not null, "channel" text not null, "market" text not null default 'default', "remote_claim_id" text not null, "remote_order_number" text not null, "marketplace_order_id" text null, "order_id" text null, "status" text not null, "remote_status" text not null, "items" jsonb not null, "claimed_at" timestamptz not null, "remote_updated_at" timestamptz null, "waiting_since" timestamptz null, "deadline_at" timestamptz null, "deadline_alerted_at" timestamptz null, "auto_accepted" boolean not null default false, "restock" boolean not null default false, "reject_reason_id" text null, "reject_text" text null, "decided_by" text null, "decided_at" timestamptz null, "decision_attempts" integer not null default 0, "decision_retry_after" timestamptz null, "decision_error" text null, "record_state" text null, "record_attempts" integer not null default 0, "record_retry_after" timestamptz null, "record_error" text null, "return_request_id" text null, "erased_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_claim_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_claim_deleted_at" ON "marketplace_claim" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_claim_channel_market_remote_claim_id_unique" ON "marketplace_claim" ("channel", "market", "remote_claim_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_claim_channel_status" ON "marketplace_claim" ("channel", "status") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_claim_order_id" ON "marketplace_claim" ("order_id") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "marketplace_claim" cascade;`)
    this.addSql(
      `alter table if exists "marketplace_package" drop column if exists "cancel_request", drop column if exists "cancel_attempts", drop column if exists "cancel_retry_after", drop column if exists "cancel_error";`
    )
  }
}
