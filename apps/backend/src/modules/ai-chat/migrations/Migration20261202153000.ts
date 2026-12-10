import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261202153000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "ai_chat_conversation" ("id" text not null, "user_id" text not null, "title" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "ai_chat_conversation_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_chat_conversation_deleted_at" ON "ai_chat_conversation" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_chat_conversation_user_id_updated_at" ON "ai_chat_conversation" ("user_id", "updated_at") WHERE deleted_at IS NULL;`
    )

    this.addSql(
      `create table if not exists "ai_chat_message" ("id" text not null, "conversation_id" text not null, "role" text check ("role" in ('user', 'assistant')) not null, "blocks" jsonb not null, "model_context" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "ai_chat_message_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_chat_message_deleted_at" ON "ai_chat_message" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_chat_message_conversation_id_created_at" ON "ai_chat_message" ("conversation_id", "created_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "ai_chat_conversation" cascade;`)
    this.addSql(`drop table if exists "ai_chat_message" cascade;`)
  }
}
