import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The follow-up questions offered under a chat reply (adr/0093 Ek
 * 2026-12-03), so a conversation read again shows them; null on every
 * message before them and on a reply that offers none. May run again.
 */
export class Migration20261203120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "ai_chat_message" add column if not exists "suggestions" jsonb null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "ai_chat_message" drop column if exists "suggestions";`)
  }
}
