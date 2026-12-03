import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The low-credit warning's memory (`ai_credit_alert`): a row per period
 * of the platform's credits, the level last warned of. Written by hand
 * (no env in the agent's worktree) in the form `db:generate` gives;
 * `medusa db:generate ai` against it should report no changes.
 */
export class Migration20261203190000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "ai_credit_alert" ("id" text not null, "period" text not null, "level" text check ("level" in ('ok', 'low', 'empty')) not null default 'ok', "credits_left" integer not null default 0, "crossings" integer not null default 0,"created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "ai_credit_alert_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_credit_alert_deleted_at" ON "ai_credit_alert" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_ai_credit_alert_period_unique" ON "ai_credit_alert" ("period") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "ai_credit_alert" cascade;`)
  }
}
