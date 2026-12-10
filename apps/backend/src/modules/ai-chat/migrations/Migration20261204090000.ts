import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The chat's approved actions (adr/0093 Ek 2026-12-04): a proposal kept
 * beside the reply that shows its card, run only on its person's click.
 * May run again.
 */
export class Migration20261204090000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "ai_chat_action" ("id" text not null, "user_id" text not null, "conversation_id" text not null, "message_id" text not null, "kind" text not null, "locale" text not null, "payload" jsonb not null, "preview" jsonb not null, "status" text not null, "result" jsonb null, "error_code" text null, "expires_at" timestamptz not null, "undo_until" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "ai_chat_action_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_chat_action_deleted_at" ON "ai_chat_action" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_chat_action_conversation_id" ON "ai_chat_action" ("conversation_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_chat_action_message_id" ON "ai_chat_action" ("message_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_chat_action_user_id_created_at" ON "ai_chat_action" ("user_id", "created_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "ai_chat_action" cascade;`)
  }
}
