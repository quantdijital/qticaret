import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * adr/0061 Ek "Destek talepleri" (2026-12-01): images on support requests,
 * kept with the request in this database (never a bucket): the request's
 * or the message's removal takes its images with it. The bytes are stored
 * as they are (already compressed: no second compression is tried).
 */
export class Migration20261201183000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "support_attachment" ("id" text not null, "tenant_id" text not null, "request_id" text null, "message_id" text null, "side" text check ("side" in ('shop', 'staff')) not null, "uploader_id" text not null, "mime_type" text check ("mime_type" in ('image/jpeg', 'image/png', 'image/webp')) not null, "size" integer not null, "width" integer not null, "height" integer not null, "data" bytea not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "support_attachment_pkey" primary key ("id"));`
    )
    this.addSql(`alter table "support_attachment" alter column "data" set storage external;`)
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_support_attachment_deleted_at" ON "support_attachment" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_support_attachment_message_id" ON "support_attachment" ("message_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_support_attachment_request_id" ON "support_attachment" ("request_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_support_attachment_side_uploader_id" ON "support_attachment" ("side", "uploader_id") WHERE deleted_at IS NULL AND message_id IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_support_attachment_tenant_id" ON "support_attachment" ("tenant_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "support_attachment" add constraint "support_attachment_request_id_foreign" foreign key ("request_id") references "support_request" ("id") on update cascade on delete cascade;`
    )
    this.addSql(
      `alter table if exists "support_attachment" add constraint "support_attachment_message_id_foreign" foreign key ("message_id") references "support_message" ("id") on update cascade on delete cascade;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "support_attachment" cascade;`)
  }
}
