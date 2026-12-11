import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Security review of PR #735 (adr/0094 Ek 2026-12-11): a 2FA reset or
 * turning one's 2FA off ends app sessions (`mfa_reset`, `mfa_disabled`),
 * and each session keeps when its credentials were last proved
 * (`opened_at`), so one opened before a password change is refused even if
 * ending it failed. Rows already there count from their creation.
 */
export class Migration20261211213000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "staff_app_session" drop constraint if exists "staff_app_session_revoked_reason_check";`
    )
    this.addSql(
      `alter table if exists "staff_app_session" add constraint "staff_app_session_revoked_reason_check" check("revoked_reason" in ('logout', 'password_change', 'end_others', 'staff_removed', 'reuse', 'mfa_reset', 'mfa_disabled'));`
    )
    this.addSql(
      `alter table if exists "staff_app_session" add column if not exists "opened_at" timestamptz null;`
    )
    this.addSql(
      `update "staff_app_session" set "opened_at" = "created_at" where "opened_at" is null;`
    )
    this.addSql(`alter table if exists "staff_app_session" alter column "opened_at" set not null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "staff_app_session" drop column if exists "opened_at";`)
    this.addSql(
      `update "staff_app_session" set "revoked_reason" = 'logout' where "revoked_reason" in ('mfa_reset', 'mfa_disabled');`
    )
    this.addSql(
      `alter table if exists "staff_app_session" drop constraint if exists "staff_app_session_revoked_reason_check";`
    )
    this.addSql(
      `alter table if exists "staff_app_session" add constraint "staff_app_session_revoked_reason_check" check("revoked_reason" in ('logout', 'password_change', 'end_others', 'staff_removed', 'reuse'));`
    )
  }
}
