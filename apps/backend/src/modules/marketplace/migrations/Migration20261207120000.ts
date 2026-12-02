import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * T-P8 follow-up: when a claim's decision last went to the marketplace
 * (`decision_sent_at`), so a decision not seen yet is read again for a
 * while before it is sent again. Additive only.
 */
export class Migration20261207120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_claim" add column if not exists "decision_sent_at" timestamptz null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_claim" drop column if exists "decision_sent_at";`
    )
  }
}
