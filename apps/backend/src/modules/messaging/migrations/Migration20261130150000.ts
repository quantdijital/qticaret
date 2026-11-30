import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** docs/27 M1: a suppression the control plane's relay reported (SES bounce or complaint). */
export class Migration20261130150000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "message_suppression" drop constraint if exists "message_suppression_source_check";`
    )
    this.addSql(
      `alter table if exists "message_suppression" add constraint "message_suppression_source_check" check("source" in ('resend', 'netgsm', 'panel', 'smtp', 'relay'));`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "message_suppression" drop constraint if exists "message_suppression_source_check";`
    )
    this.addSql(
      `alter table if exists "message_suppression" add constraint "message_suppression_source_check" check("source" in ('resend', 'netgsm', 'panel', 'smtp'));`
    )
  }
}
