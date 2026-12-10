import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * adr/0061 Ek 2026-12-10: the control plane panel's look (one row) and its
 * images, kept in this database (never a bucket). The bytes are stored as
 * they are (already compressed: no second compression is tried).
 */
export class Migration20261210153000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "cp_appearance" ("id" text not null, "key" text check ("key" in ('platform')) not null, "brand_color" text not null, "radius" text check ("radius" in ('sharp', 'soft', 'round')) not null, "density" text check ("density" in ('comfortable', 'compact')) not null, "mode" text check ("mode" in ('light', 'dark', 'system')) not null, "sidebar" text check ("sidebar" in ('dark', 'light', 'brand')) not null, "sidebar_mode" text check ("sidebar_mode" in ('expanded', 'collapsed', 'auto')) not null, "surface" text check ("surface" in ('brand', 'neutral', 'warm', 'cool')) not null, "logo_light_id" text null, "logo_dark_id" text null, "favicon_id" text null, "updated_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "cp_appearance_pkey" primary key ("id"));`
    )
    // Security review L1: the database holds the look to its shape too (a colour, image ids only)
    this.addSql(
      `alter table "cp_appearance" add constraint "cp_appearance_brand_color_check" check ("brand_color" ~ '^#[0-9a-f]{6}$');`
    )
    for (const column of ["logo_light_id", "logo_dark_id", "favicon_id"]) {
      this.addSql(
        `alter table "cp_appearance" add constraint "cp_appearance_${column}_check" check ("${column}" is null or "${column}" ~ '^cpimg_[A-Za-z0-9]{1,60}$');`
      )
    }
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cp_appearance_deleted_at" ON "cp_appearance" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_cp_appearance_key_unique" ON "cp_appearance" ("key") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `create table if not exists "cp_appearance_image" ("id" text not null, "kind" text check ("kind" in ('logo_light', 'logo_dark', 'favicon')) not null, "mime_type" text check ("mime_type" in ('image/jpeg', 'image/png', 'image/webp')) not null, "size" integer not null, "width" integer not null, "height" integer not null, "uploaded_by" text not null, "data" bytea not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "cp_appearance_image_pkey" primary key ("id"));`
    )
    this.addSql(`alter table "cp_appearance_image" alter column "data" set storage external;`)
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cp_appearance_image_deleted_at" ON "cp_appearance_image" ("deleted_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "cp_appearance_image" cascade;`)
    this.addSql(`drop table if exists "cp_appearance" cascade;`)
  }
}
