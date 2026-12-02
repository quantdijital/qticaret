import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * F16 (adr/0091 §5): what each shop runs (`provisioning_shop_image`), and
 * runs of kind `rollback` (a shop back on the images it ran before).
 */
export class Migration20261201204700 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "provisioning_run" drop constraint if exists "provisioning_run_kind_check";`
    )
    this.addSql(
      `alter table if exists "provisioning_run" add constraint "provisioning_run_kind_check" check("kind" in ('create', 'upgrade', 'apply_pack', 'rotate_keys', 'stop', 'start', 'invite', 'close', 'backup', 'remove', 'purge', 'rollback'));`
    )

    this.addSql(
      `create table if not exists "provisioning_shop_image" ("id" text not null, "tenant_id" text not null, "backend_image" text not null, "backend_image_id" text not null, "storefront_image" text not null, "storefront_image_id" text not null, "version" text null, "commit" text null, "started_at" timestamptz not null, "run_id" text null, "previous_backend_image" text null, "previous_backend_image_id" text null, "previous_storefront_image" text null, "previous_storefront_image_id" text null, "previous_version" text null, "previous_commit" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "provisioning_shop_image_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_provisioning_shop_image_tenant_id_unique" ON "provisioning_shop_image" ("tenant_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_provisioning_shop_image_deleted_at" ON "provisioning_shop_image" ("deleted_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "provisioning_shop_image" cascade;`)

    this.addSql(`delete from "provisioning_run" where "kind" = 'rollback';`)
    this.addSql(
      `alter table if exists "provisioning_run" drop constraint if exists "provisioning_run_kind_check";`
    )
    this.addSql(
      `alter table if exists "provisioning_run" add constraint "provisioning_run_kind_check" check("kind" in ('create', 'upgrade', 'apply_pack', 'rotate_keys', 'stop', 'start', 'invite', 'close', 'backup', 'remove', 'purge'));`
    )
  }
}
