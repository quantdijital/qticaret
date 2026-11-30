import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * docs/27 M2 reconcile: a relay claim SES refused whose marketing credit
 * could not go back is kept, marked `failed_at`, instead of removed, so the
 * daily reconcile knows for certain the message did not go and gives the
 * credit back. The shop's retry takes the key again (a failed claim is let
 * go like a stale one); the day's cap and the month's counts skip it.
 */
export class Migration20261201150000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "email_relay_message" add column if not exists "failed_at" timestamptz null;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_relay_message_failed_at" ON "email_relay_message" ("failed_at") WHERE failed_at IS NOT NULL AND deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_email_relay_message_failed_at";`)
    this.addSql(`alter table if exists "email_relay_message" drop column if exists "failed_at";`)
  }
}
