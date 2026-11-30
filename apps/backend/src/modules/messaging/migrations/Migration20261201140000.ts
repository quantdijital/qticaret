import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * docs/27 M3 (transactional bodies): a customer message's layout in
 * blocks, per language like its words (adr/0089: the Turkish row's own,
 * another language's on its sibling row). Null: the classic layout, as
 * every message had before; nothing changes for a shop that never opens
 * the editor. May run again.
 *
 * `down` DROPS every saved layout (the messages go back to the classic
 * one): back the table up before a rollback.
 */
export class Migration20261201140000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "message_template_text" add column if not exists "body" jsonb null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "message_template_text" drop column if exists "body";`)
  }
}
