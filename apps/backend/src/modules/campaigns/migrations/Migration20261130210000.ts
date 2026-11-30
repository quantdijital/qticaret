import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * A campaign may wait for marketing e-mail credits (docs/27 M2):
 * `paused_reason` takes `credits`. Down moves such campaigns to a staff
 * pause first (the old check would refuse them), then puts it back.
 */
export class Migration20261130210000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "bulk_message" drop constraint if exists "bulk_message_paused_reason_check";`
    )
    this.addSql(
      `alter table if exists "bulk_message" add constraint "bulk_message_paused_reason_check" check ("paused_reason" in ('staff', 'quota', 'quiet_hours', 'complaints', 'channel_off', 'credits'));`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `update "bulk_message" set "paused_reason" = 'staff' where "paused_reason" = 'credits';`
    )
    this.addSql(
      `alter table if exists "bulk_message" drop constraint if exists "bulk_message_paused_reason_check";`
    )
    this.addSql(
      `alter table if exists "bulk_message" add constraint "bulk_message_paused_reason_check" check ("paused_reason" in ('staff', 'quota', 'quiet_hours', 'complaints', 'channel_off'));`
    )
  }
}
