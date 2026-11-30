import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * docs/27 M7 security review O1: a mailbox row may be `orphan` (its make
 * failed and the provider would not take it back; kept so the next change
 * or the teardown deletes it there). The status check is written again.
 */
export class Migration20261201090200 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "mailbox_account" drop constraint if exists "mailbox_account_status_check";`
    )
    this.addSql(
      `alter table if exists "mailbox_account" add constraint "mailbox_account_status_check" check ("status" in ('creating', 'active', 'suspended', 'orphan'));`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`delete from "mailbox_account" where "status" = 'orphan';`)
    this.addSql(
      `alter table if exists "mailbox_account" drop constraint if exists "mailbox_account_status_check";`
    )
    this.addSql(
      `alter table if exists "mailbox_account" add constraint "mailbox_account_status_check" check ("status" in ('creating', 'active', 'suspended'));`
    )
  }
}
