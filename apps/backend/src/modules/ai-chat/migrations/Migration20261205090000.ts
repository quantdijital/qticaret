import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Planned actions (adr/0093 Ek "Planlı eylemler"): when an approved action
 * runs and when its undo runs by itself, when it ran and when its person
 * was reminded; the minute job finds the due ones by status and time.
 * Additive; may run again.
 */
export class Migration20261205090000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "ai_chat_action" add column if not exists "run_at" timestamptz null, add column if not exists "revert_at" timestamptz null, add column if not exists "ran_at" timestamptz null, add column if not exists "reminded_at" timestamptz null, add column if not exists "approved_at" timestamptz null;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_chat_action_status_run_at" ON "ai_chat_action" ("status", "run_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_chat_action_status_revert_at" ON "ai_chat_action" ("status", "revert_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_ai_chat_action_status_revert_at";`)
    this.addSql(`drop index if exists "IDX_ai_chat_action_status_run_at";`)
    this.addSql(
      `alter table if exists "ai_chat_action" drop column if exists "approved_at", drop column if exists "reminded_at", drop column if exists "ran_at", drop column if exists "revert_at", drop column if exists "run_at";`
    )
  }
}
