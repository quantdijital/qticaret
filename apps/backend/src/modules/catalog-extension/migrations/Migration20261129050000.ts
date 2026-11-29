import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * A product's add-on texts per language (adr/0089 Ek C4 part 2): a
 * language row of `product_extension` keeps its add-ons' labels, helps
 * and choice labels by id in `addon_texts`; prices stay on the source
 * row's `addons`. Null on every existing row. May run again.
 *
 * `down` drops the column and with it every add-on translation.
 */
export class Migration20261129050000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "product_extension" add column if not exists "addon_texts" jsonb null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "product_extension" drop column if exists "addon_texts";`)
  }
}
