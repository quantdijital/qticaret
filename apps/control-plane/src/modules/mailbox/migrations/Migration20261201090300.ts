import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * docs/27 M7 kalan 7 and 8: why a mailbox is suspended. `tenant` (the shop
 * is not served), `over_quota` (its allowance went below its mailboxes),
 * `staff`. Every mailbox suspended before this was the shop's (O2).
 */
export class Migration20261201090300 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "mailbox_account" add column if not exists "suspended_reason" text check ("suspended_reason" in ('tenant', 'over_quota', 'staff')) null;`
    )
    this.addSql(
      `update "mailbox_account" set "suspended_reason" = 'tenant' where "status" = 'suspended' and "suspended_reason" is null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "mailbox_account" drop column if exists "suspended_reason";`)
  }
}
