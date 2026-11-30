import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Marketing e-mail credits (docs/27 M2): the e-mail wallet, its
 * append-only ledger of grants and expiries, one charge per message (the
 * message key unique per shop), with the checks that keep money whole (no
 * negative balance, no row of 0 credits, a row's sign follows its kind).
 * A top-up request now says what it buys (`product`): a shop may have one
 * pending request per product. The platform settings keep the e-mail
 * packs (null: the default pack). Down stops while the e-mail ledger has a
 * row or a request buys e-mail credits.
 */
export class Migration20261130200000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "email_credit_wallet" ("id" text not null, "tenant_id" text not null, "plan_balance" integer not null default 0, "plan_period" text null, "plan_allowance" integer not null default 0, "purchased_balance" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "email_credit_wallet_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_credit_wallet_deleted_at" ON "email_credit_wallet" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_credit_wallet_tenant_id_unique" ON "email_credit_wallet" ("tenant_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table "email_credit_wallet" add constraint "email_credit_wallet_balances_check" check ("plan_balance" >= 0 and "purchased_balance" >= 0 and "plan_allowance" >= 0);`
    )

    this.addSql(
      `create table if not exists "email_credit_entry" ("id" text not null, "tenant_id" text not null, "kind" text check ("kind" in ('grant_plan_monthly', 'grant_purchase', 'expire')) not null, "amount" integer not null, "bucket" text check ("bucket" in ('plan', 'purchased')) not null, "grant_ref" text null, "note" text null, "actor" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "email_credit_entry_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_credit_entry_deleted_at" ON "email_credit_entry" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_credit_entry_tenant_id_created_at" ON "email_credit_entry" ("tenant_id", "created_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_credit_entry_grant_ref_unique" ON "email_credit_entry" ("grant_ref") WHERE grant_ref IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(
      `alter table "email_credit_entry" add constraint "email_credit_entry_kind_sign_check" check (("kind" = 'expire' and "amount" < 0) or ("kind" in ('grant_plan_monthly', 'grant_purchase') and "amount" > 0));`
    )
    this.addSql(
      `create or replace function "email_credit_entry_append_only"() returns trigger language plpgsql as $$ begin raise exception 'email_credit_entry is append-only' using errcode = 'restrict_violation'; end; $$;`
    )
    this.addSql(
      `create trigger "email_credit_entry_append_only" before update or delete on "email_credit_entry" for each row execute function "email_credit_entry_append_only"();`
    )
    this.addSql(
      `create trigger "email_credit_entry_no_truncate" before truncate on "email_credit_entry" for each statement execute function "email_credit_entry_append_only"();`
    )

    this.addSql(
      `create table if not exists "email_credit_charge" ("id" text not null, "tenant_id" text not null, "message_key" text not null, "bucket" text check ("bucket" in ('plan', 'purchased')) not null, "status" text check ("status" in ('charged', 'released')) not null default 'charged', "period" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "email_credit_charge_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_credit_charge_deleted_at" ON "email_credit_charge" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_credit_charge_tenant_id_message_key_unique" ON "email_credit_charge" ("tenant_id", "message_key") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_credit_charge_tenant_id_period" ON "email_credit_charge" ("tenant_id", "period") WHERE deleted_at IS NULL;`
    )

    this.addSql(
      `alter table if exists "ai_credit_order" add column if not exists "product" text check ("product" in ('ai', 'email_marketing')) not null default 'ai';`
    )
    this.addSql(`DROP INDEX IF EXISTS "IDX_ai_credit_order_tenant_id_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_ai_credit_order_tenant_id_product_unique" ON "ai_credit_order" ("tenant_id", "product") WHERE status = 'pending' AND deleted_at IS NULL;`
    )

    this.addSql(
      `alter table if exists "ai_credit_setting" add column if not exists "email_packs" jsonb null;`
    )
    this.addSql(
      `alter table "ai_credit_setting" add constraint "ai_credit_setting_email_packs_check" check ("email_packs" is null or (jsonb_typeof("email_packs") = 'array' and jsonb_array_length("email_packs") <= 10));`
    )
  }

  override async down(): Promise<void> {
    // The ledger is the record of money: never dropped by a rollback with rows in it
    this.addSql(
      `do $$ begin if exists (select 1 from "email_credit_entry") or exists (select 1 from "email_credit_charge") or exists (select 1 from "ai_credit_order" where "product" = 'email_marketing') then raise exception 'e-mail credits have rows: not dropped by a rollback' using errcode = 'restrict_violation'; end if; end $$;`
    )
    this.addSql(
      `alter table if exists "ai_credit_setting" drop constraint if exists "ai_credit_setting_email_packs_check";`
    )
    this.addSql(`alter table if exists "ai_credit_setting" drop column if exists "email_packs";`)
    this.addSql(`DROP INDEX IF EXISTS "IDX_ai_credit_order_tenant_id_product_unique";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_ai_credit_order_tenant_id_unique" ON "ai_credit_order" ("tenant_id") WHERE status = 'pending' AND deleted_at IS NULL;`
    )
    this.addSql(`alter table if exists "ai_credit_order" drop column if exists "product";`)
    this.addSql(`drop table if exists "email_credit_charge" cascade;`)
    this.addSql(`drop trigger if exists "email_credit_entry_no_truncate" on "email_credit_entry";`)
    this.addSql(`drop trigger if exists "email_credit_entry_append_only" on "email_credit_entry";`)
    this.addSql(`drop function if exists "email_credit_entry_append_only"();`)
    this.addSql(`drop table if exists "email_credit_entry" cascade;`)
    this.addSql(`drop table if exists "email_credit_wallet" cascade;`)
  }
}
