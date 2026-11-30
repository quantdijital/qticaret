import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Mağaza No (owner decision 2026-11-29): every shop's short random number.
 * The shops made before it get one here (six digits, no leading zero, none
 * twice; a deleted row's too, so a number is never handed on), then the
 * column is required and unique: the model's index over live rows, and a
 * second one over every row (`IDX_tenant_shop_no_ever`, written here by
 * hand: Medusa's DML adds `WHERE deleted_at IS NULL` to every index it
 * declares, so the model cannot say it), which keeps a soft-deleted shop's
 * number from ever being given again. New shops draw theirs at creation
 * (lib/tenants/shop-no.ts). `random()` is enough here: the number is no
 * secret, it only must not follow the creation order.
 */
export class Migration20261130223000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "tenant" add column if not exists "shop_no" text null;`)
    this.addSql(`
      DO $$
      DECLARE
        row record;
        candidate text;
      BEGIN
        FOR row IN SELECT id FROM "tenant" WHERE shop_no IS NULL ORDER BY created_at LOOP
          LOOP
            candidate := (100000 + floor(random() * 900000))::int::text;
            EXIT WHEN NOT EXISTS (SELECT 1 FROM "tenant" WHERE shop_no = candidate);
          END LOOP;
          UPDATE "tenant" SET shop_no = candidate WHERE id = row.id;
        END LOOP;
      END $$;
    `)
    this.addSql(`alter table if exists "tenant" alter column "shop_no" set not null;`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tenant_shop_no_unique" ON "tenant" ("shop_no") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tenant_shop_no_ever" ON "tenant" ("shop_no");`
    )
  }

  /**
   * Undone, the numbers stay: owners have them in their invitation e-mail
   * and type them at the panel entry, so dropping the column would hand
   * every shop a new number when it runs again. Only the indexes and the
   * NOT NULL go; `up` keeps what is there and draws only for empty rows.
   */
  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_tenant_shop_no_ever";`)
    this.addSql(`drop index if exists "IDX_tenant_shop_no_unique";`)
    this.addSql(`alter table if exists "tenant" alter column "shop_no" drop not null;`)
  }
}
