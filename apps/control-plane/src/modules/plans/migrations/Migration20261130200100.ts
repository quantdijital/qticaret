import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const BEFORE =
  "'products', 'orders_per_month', 'staff', 'storage_mb', 'llm_credits_per_month', 'custom_domains', 'ai_free_credits_per_month'"
const AFTER = `${BEFORE}, 'email_marketing_monthly'`

/**
 * The limit key `email_marketing_monthly` (docs/27 M2): the marketing
 * e-mail credits a package gives each month, and a shop's exception to it.
 * Down removes the rows holding the key first (they would break the
 * check), then puts the old check back. Note: that deletes every shop's
 * own `email_marketing_monthly` exception (`tenant_override`) for good;
 * a later up does not bring them back. Export them before rolling back
 * (docs/27 M2, Göç geri alma notu).
 */
export class Migration20261130200100 extends Migration {
  override async up(): Promise<void> {
    this.checks(AFTER)
  }

  override async down(): Promise<void> {
    this.addSql(`delete from "package_limit" where "key" = 'email_marketing_monthly';`)
    this.addSql(`delete from "tenant_override" where "key" = 'email_marketing_monthly';`)
    this.checks(BEFORE)
  }

  private checks(keys: string): void {
    for (const table of ["package_limit", "tenant_override"]) {
      this.addSql(
        `alter table if exists "${table}" drop constraint if exists "${table}_key_check";`
      )
      this.addSql(
        `alter table if exists "${table}" add constraint "${table}_key_check" check("key" in (${keys}));`
      )
    }
  }
}
