import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Rows per language (adr/0089, docs/24 C4) for `product_extension`, `collection_extension`, `category_extension`, `category_image`:
 * every existing row becomes the default language's source row ('tr',
 * approved, no source); another language's texts are sibling rows hanging
 * off it (`source_id`, one per language, deleted with it). Handles and
 * other one-per-shop keys stay unique among source rows only. Every
 * statement may run again (columns, constraints and indexes guarded).
 *
 * `down` DELETES every language row permanently (they have no meaning
 * without the columns): back the tables up before a rollback.
 */
export class Migration20261129040200 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "product_extension" add column if not exists "locale" text not null default 'tr', add column if not exists "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', add column if not exists "source_id" text null;`
    )
    this.addSql(
      `alter table if exists "product_extension" drop constraint if exists "product_extension_source_id_foreign";`
    )
    this.addSql(
      `alter table if exists "product_extension" add constraint "product_extension_source_id_foreign" foreign key ("source_id") references "product_extension" ("id") on update cascade on delete cascade;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_product_extension_source_id" ON "product_extension" ("source_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_product_extension_source_id_locale_unique" ON "product_extension" ("source_id", "locale") WHERE source_id IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "collection_extension" add column if not exists "locale" text not null default 'tr', add column if not exists "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', add column if not exists "source_id" text null;`
    )
    this.addSql(
      `alter table if exists "collection_extension" drop constraint if exists "collection_extension_source_id_foreign";`
    )
    this.addSql(
      `alter table if exists "collection_extension" add constraint "collection_extension_source_id_foreign" foreign key ("source_id") references "collection_extension" ("id") on update cascade on delete cascade;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_collection_extension_source_id" ON "collection_extension" ("source_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_collection_extension_source_id_locale_unique" ON "collection_extension" ("source_id", "locale") WHERE source_id IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "category_extension" add column if not exists "locale" text not null default 'tr', add column if not exists "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', add column if not exists "source_id" text null;`
    )
    this.addSql(
      `alter table if exists "category_extension" drop constraint if exists "category_extension_source_id_foreign";`
    )
    this.addSql(
      `alter table if exists "category_extension" add constraint "category_extension_source_id_foreign" foreign key ("source_id") references "category_extension" ("id") on update cascade on delete cascade;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_category_extension_source_id" ON "category_extension" ("source_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_category_extension_source_id_locale_unique" ON "category_extension" ("source_id", "locale") WHERE source_id IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(`drop index if exists "IDX_category_extension_category";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_category_extension_category" ON "category_extension" ("category_id") WHERE source_id IS NULL AND deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "category_image" add column if not exists "locale" text not null default 'tr', add column if not exists "translation_status" text check ("translation_status" in ('draft', 'pending_review', 'approved')) not null default 'approved', add column if not exists "source_id" text null;`
    )
    this.addSql(
      `alter table if exists "category_image" drop constraint if exists "category_image_source_id_foreign";`
    )
    this.addSql(
      `alter table if exists "category_image" add constraint "category_image_source_id_foreign" foreign key ("source_id") references "category_image" ("id") on update cascade on delete cascade;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_category_image_source_id" ON "category_image" ("source_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_category_image_source_id_locale_unique" ON "category_image" ("source_id", "locale") WHERE source_id IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(`drop index if exists "IDX_category_image_category";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_category_image_category" ON "category_image" ("category_id") WHERE source_id IS NULL AND deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    // Permanent: language rows go (see above); guarded for a table without the column
    this.addSql(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'category_image' AND column_name = 'source_id') THEN DELETE FROM "category_image" WHERE "source_id" IS NOT NULL; END IF; END $$;`
    )
    this.addSql(
      `alter table if exists "category_image" drop constraint if exists "category_image_source_id_foreign";`
    )
    this.addSql(`drop index if exists "IDX_category_image_source_id";`)
    this.addSql(`drop index if exists "IDX_category_image_source_id_locale_unique";`)
    this.addSql(`drop index if exists "IDX_category_image_category";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_category_image_category" ON "category_image" ("category_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "category_image" drop column if exists "locale", drop column if exists "translation_status", drop column if exists "source_id";`
    )
    this.addSql(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'category_extension' AND column_name = 'source_id') THEN DELETE FROM "category_extension" WHERE "source_id" IS NOT NULL; END IF; END $$;`
    )
    this.addSql(
      `alter table if exists "category_extension" drop constraint if exists "category_extension_source_id_foreign";`
    )
    this.addSql(`drop index if exists "IDX_category_extension_source_id";`)
    this.addSql(`drop index if exists "IDX_category_extension_source_id_locale_unique";`)
    this.addSql(`drop index if exists "IDX_category_extension_category";`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_category_extension_category" ON "category_extension" ("category_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "category_extension" drop column if exists "locale", drop column if exists "translation_status", drop column if exists "source_id";`
    )
    this.addSql(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'collection_extension' AND column_name = 'source_id') THEN DELETE FROM "collection_extension" WHERE "source_id" IS NOT NULL; END IF; END $$;`
    )
    this.addSql(
      `alter table if exists "collection_extension" drop constraint if exists "collection_extension_source_id_foreign";`
    )
    this.addSql(`drop index if exists "IDX_collection_extension_source_id";`)
    this.addSql(`drop index if exists "IDX_collection_extension_source_id_locale_unique";`)
    this.addSql(
      `alter table if exists "collection_extension" drop column if exists "locale", drop column if exists "translation_status", drop column if exists "source_id";`
    )
    this.addSql(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'product_extension' AND column_name = 'source_id') THEN DELETE FROM "product_extension" WHERE "source_id" IS NOT NULL; END IF; END $$;`
    )
    this.addSql(
      `alter table if exists "product_extension" drop constraint if exists "product_extension_source_id_foreign";`
    )
    this.addSql(`drop index if exists "IDX_product_extension_source_id";`)
    this.addSql(`drop index if exists "IDX_product_extension_source_id_locale_unique";`)
    this.addSql(
      `alter table if exists "product_extension" drop column if exists "locale", drop column if exists "translation_status", drop column if exists "source_id";`
    )
  }
}
