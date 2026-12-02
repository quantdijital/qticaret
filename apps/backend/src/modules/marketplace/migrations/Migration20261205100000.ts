import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * T-P7b's invoice on the package (docs/entegrasyonlar/pazaryeri.md §5):
 * our e-invoice it carries, the PDF the shop gave for one made elsewhere,
 * the document waiting to go (`link`/`file`) and the invoice's date.
 * `invoice_link_sent_at` (T-P5) marks the document sent;
 * `invoice_link_revoked_at` closes the public link after a KVKK erasure
 * (PR #648 review D1). Additive only.
 */
export class Migration20261205100000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "marketplace_package" add column if not exists "invoice_id" text null, add column if not exists "invoice_file_id" text null, add column if not exists "invoice_doc" text null, add column if not exists "invoice_issued_at" timestamptz null, add column if not exists "invoice_link_revoked_at" timestamptz null;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_marketplace_package_invoice_doc" ON "marketplace_package" ("channel") WHERE invoice_doc IS NOT NULL AND invoice_link_sent_at IS NULL AND deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_marketplace_package_invoice_doc";`)
    this.addSql(
      `alter table if exists "marketplace_package" drop column if exists "invoice_id", drop column if exists "invoice_file_id", drop column if exists "invoice_doc", drop column if exists "invoice_issued_at", drop column if exists "invoice_link_revoked_at";`
    )
  }
}
