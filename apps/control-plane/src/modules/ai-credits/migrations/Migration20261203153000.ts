import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The AI credits' usage statement (docs/23): the platform settings keep
 * what one credit sells for (`credit_value_micros`, millionths of a US
 * dollar; 0.01 USD at first) for the statement's margin, and the month's
 * grant a package without its own would give (`default_monthly_allowance`,
 * 500; kept, not applied yet). A shop's operations are read by month: an
 * index on the shop and the time. Down drops the three.
 */
export class Migration20261203153000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "ai_credit_setting" add column if not exists "credit_value_micros" integer not null default 10000, add column if not exists "default_monthly_allowance" integer not null default 500;`
    )
    this.addSql(
      `alter table "ai_credit_setting" add constraint "ai_credit_setting_usage_values_check" check ("credit_value_micros" between 0 and 10000000 and "default_monthly_allowance" between 0 and 100000);`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_credit_operation_tenant_id_created_at" ON "ai_credit_operation" ("tenant_id", "created_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_ai_credit_operation_tenant_id_created_at";`)
    this.addSql(
      `alter table if exists "ai_credit_setting" drop constraint if exists "ai_credit_setting_usage_values_check";`
    )
    this.addSql(
      `alter table if exists "ai_credit_setting" drop column if exists "credit_value_micros", drop column if exists "default_monthly_allowance";`
    )
  }
}
