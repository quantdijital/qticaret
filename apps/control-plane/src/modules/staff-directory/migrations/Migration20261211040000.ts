import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * adr/0094 Ek 2026-12-11 §5: the shops' staff e-mails as keyed hashes (64
 * hex characters, `hashPii`), never the addresses; one row per shop and
 * hash. The database holds the shapes too: a tenant id, a hash.
 */
export class Migration20261211040000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "cp_staff_directory" ("id" text not null, "tenant_id" text not null, "email_hash" text not null, "reported_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "cp_staff_directory_pkey" primary key ("id"));`
    )
    this.addSql(
      `alter table "cp_staff_directory" add constraint "cp_staff_directory_tenant_id_check" check ("tenant_id" ~ '^ten_[0-9A-Za-z]{1,60}$');`
    )
    this.addSql(
      `alter table "cp_staff_directory" add constraint "cp_staff_directory_email_hash_check" check ("email_hash" ~ '^[0-9a-f]{64}$');`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cp_staff_directory_deleted_at" ON "cp_staff_directory" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_cp_staff_directory_tenant_id_email_hash_unique" ON "cp_staff_directory" ("tenant_id", "email_hash") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cp_staff_directory_email_hash" ON "cp_staff_directory" ("email_hash") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "cp_staff_directory" cascade;`)
  }
}
