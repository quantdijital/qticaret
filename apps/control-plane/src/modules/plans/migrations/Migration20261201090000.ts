import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const BEFORE =
  "'products', 'orders_per_month', 'staff', 'storage_mb', 'llm_credits_per_month', 'custom_domains', 'ai_free_credits_per_month', 'email_marketing_monthly'"
const AFTER = `${BEFORE}, 'mailboxes_included'`

/**
 * The limit key `mailboxes_included` (docs/27 M7): the mailboxes on the
 * shop's domain its package includes, and a shop's exception to it. Down
 * removes the rows holding the key first (they would break the check),
 * then puts the old check back; a shop's own exception is then gone for
 * good (export `tenant_override` rows with the key before rolling back).
 */
export class Migration20261201090000 extends Migration {
  override async up(): Promise<void> {
    this.checks(AFTER)
  }

  override async down(): Promise<void> {
    this.addSql(`delete from "package_limit" where "key" = 'mailboxes_included';`)
    this.addSql(`delete from "tenant_override" where "key" = 'mailboxes_included';`)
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
