import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * PR #582 security review: a forward target SES bounced for good or its
 * owner marked as spam is stopped for that shop alone (O-1:
 * `stopped_reason`, `stopped_at`); a shop whose forwards draw too many
 * complaints or bounces has its forwarding turned off (O-2:
 * `auto_off_reason`, `auto_off_at`); the SES tenant its identity was
 * associated with, so a teardown takes that one off (D-4: `ses_tenant_name`).
 */
export class Migration20261201090400 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "email_forward_target" add column if not exists "stopped_reason" text check ("stopped_reason" in ('bounce', 'complaint')) null, add column if not exists "stopped_at" timestamptz null;`
    )
    this.addSql(
      `alter table if exists "email_forwarding" add column if not exists "auto_off_reason" text check ("auto_off_reason" in ('complaints', 'bounces')) null, add column if not exists "auto_off_at" timestamptz null, add column if not exists "ses_tenant_name" text null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "email_forward_target" drop column if exists "stopped_reason", drop column if exists "stopped_at";`
    )
    this.addSql(
      `alter table if exists "email_forwarding" drop column if exists "auto_off_reason", drop column if exists "auto_off_at", drop column if exists "ses_tenant_name";`
    )
  }
}
