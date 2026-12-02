import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * T-P9's customer questions and settlement statement (entegrator-
 * ozellikleri.md §7.1): `marketplace_question` (the text may hold personal
 * data: KVKK envanteri), `marketplace_settlement` (kuruş, numeric), and
 * `question` as an issue's subject (a rejected answer). Additive only.
 */
export class Migration20261204180000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "marketplace_question" ("id" text not null, "channel" text not null, "market" text not null default 'default', "remote_id" text not null, "product_main_id" text null, "product_name" text null, "web_url" text null, "text" text not null, "user_name" text null, "public" boolean not null default true, "status" text not null, "remote_status" text not null, "asked_at" timestamptz not null, "answer_text" text null, "answered_at" timestamptz null, "answer_source" text null, "answer_state" text null, "answer_attempted_at" timestamptz null, "answer_error" text null, "answered_by" text null, "reject_reason" text null, "erased_at" timestamptz null, "last_read_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_question_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_question_deleted_at" ON "marketplace_question" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_question_channel_market_remote_id_unique" ON "marketplace_question" ("channel", "market", "remote_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_question_channel_market_status_asked_at" ON "marketplace_question" ("channel", "market", "status", "asked_at") WHERE deleted_at IS NULL;`
    )

    this.addSql(
      `create table if not exists "marketplace_settlement" ("id" text not null, "channel" text not null, "market" text not null default 'default', "remote_id" text not null, "transaction_type" text not null, "order_number" text null, "package_id" text null, "barcode" text null, "transaction_at" timestamptz not null, "payment_at" timestamptz null, "payment_order_id" text null, "debt" numeric not null, "raw_debt" jsonb not null, "credit" numeric not null, "raw_credit" jsonb not null, "commission_rate" numeric null, "raw_commission_rate" jsonb null, "commission_amount" numeric null, "raw_commission_amount" jsonb null, "seller_revenue" numeric null, "raw_seller_revenue" jsonb null, "currency" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "marketplace_settlement_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_settlement_deleted_at" ON "marketplace_settlement" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_marketplace_settlement_channel_market_remote_id_transaction_type_unique" ON "marketplace_settlement" ("channel", "market", "remote_id", "transaction_type") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_settlement_channel_market_transaction_at" ON "marketplace_settlement" ("channel", "market", "transaction_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_settlement_channel_market_barcode" ON "marketplace_settlement" ("channel", "market", "barcode") WHERE deleted_at IS NULL;`
    )

    this.addSql(
      `alter table if exists "marketplace_issue" drop constraint if exists "marketplace_issue_subject_type_check";`
    )
    this.addSql(
      `alter table if exists "marketplace_issue" add constraint "marketplace_issue_subject_type_check" check ("subject_type" in ('listing', 'order', 'package', 'account', 'job', 'question'));`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "marketplace_question" cascade;`)
    this.addSql(`drop table if exists "marketplace_settlement" cascade;`)
    this.addSql(`delete from "marketplace_issue" where "subject_type" = 'question';`)
    this.addSql(
      `alter table if exists "marketplace_issue" drop constraint if exists "marketplace_issue_subject_type_check";`
    )
    this.addSql(
      `alter table if exists "marketplace_issue" add constraint "marketplace_issue_subject_type_check" check ("subject_type" in ('listing', 'order', 'package', 'account', 'job'));`
    )
  }
}
