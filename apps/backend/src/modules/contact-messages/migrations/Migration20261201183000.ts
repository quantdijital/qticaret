import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Lead forms (2026-12-01): a contact section set to `demo` or `quote` keeps
 * its message under that subject; the company and website sealed with the
 * rest, the size and platform asked in `details`. Only the subject's check
 * changes. Down removes such messages first (they would break the check).
 */
export class Migration20261201183000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "contact_message" drop constraint if exists "contact_message_subject_check";`
    )
    this.addSql(
      `alter table if exists "contact_message" add constraint "contact_message_subject_check" check("subject" in ('order', 'product', 'return', 'payment', 'kvkk', 'booking', 'demo', 'quote', 'other'));`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`delete from "contact_message" where "subject" in ('demo', 'quote');`)
    this.addSql(
      `alter table if exists "contact_message" drop constraint if exists "contact_message_subject_check";`
    )
    this.addSql(
      `alter table if exists "contact_message" add constraint "contact_message_subject_check" check("subject" in ('order', 'product', 'return', 'payment', 'kvkk', 'booking', 'other'));`
    )
  }
}
