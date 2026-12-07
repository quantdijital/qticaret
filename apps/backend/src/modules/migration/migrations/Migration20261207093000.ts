import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The panel's whole old-order archive (adr/0042 §4, Siparişler > Önceki
 * platform) is read newest first across customers (`placed_at DESC, id
 * DESC`); this index serves it read backwards, so a page never sorts the
 * whole table. Expand-only.
 */
export class Migration20261207093000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_legacy_order_placed_at_id" ON "legacy_order" ("placed_at", "id") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_legacy_order_placed_at_id";`)
  }
}
