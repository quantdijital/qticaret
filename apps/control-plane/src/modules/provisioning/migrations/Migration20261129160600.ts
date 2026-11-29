import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** F16.11: runs of kind `remove` (a setup that never went live) and `purge` (a closed shop's data). */
export class Migration20261129160600 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "provisioning_run" drop constraint if exists "provisioning_run_kind_check";`
    )

    this.addSql(
      `alter table if exists "provisioning_run" add constraint "provisioning_run_kind_check" check("kind" in ('create', 'upgrade', 'apply_pack', 'rotate_keys', 'stop', 'start', 'invite', 'close', 'backup', 'remove', 'purge'));`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`delete from "provisioning_run" where "kind" in ('remove', 'purge');`)

    this.addSql(
      `alter table if exists "provisioning_run" drop constraint if exists "provisioning_run_kind_check";`
    )

    this.addSql(
      `alter table if exists "provisioning_run" add constraint "provisioning_run_kind_check" check("kind" in ('create', 'upgrade', 'apply_pack', 'rotate_keys', 'stop', 'start', 'invite', 'close', 'backup'));`
    )
  }
}
