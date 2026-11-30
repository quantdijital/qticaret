import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** adr/0061 Ek "Destek talepleri": the shops' support requests and their messages. */
export class Migration20261130180000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "support_request" ("id" text not null, "number" integer not null, "tenant_id" text not null, "subject" text not null, "category" text check ("category" in ('payment', 'shipping', 'design', 'invoice', 'technical', 'other')) not null, "status" text check ("status" in ('open', 'closed')) not null default 'open', "last_public_from" text check ("last_public_from" in ('shop', 'staff')) not null default 'shop', "opened_by_id" text not null, "opened_by_name" text not null, "assignee_id" text null, "last_message_at" timestamptz not null, "last_shop_at" timestamptz not null, "last_staff_at" timestamptz null, "shop_read_at" timestamptz null, "staff_read_at" timestamptz null, "closed_at" timestamptz null, "message_count" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "support_request_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_support_request_deleted_at" ON "support_request" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_support_request_tenant_id_number_unique" ON "support_request" ("tenant_id", "number") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_support_request_tenant_id_last_message_at" ON "support_request" ("tenant_id", "last_message_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_support_request_status_last_message_at" ON "support_request" ("status", "last_message_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `create table if not exists "support_message" ("id" text not null, "side" text check ("side" in ('shop', 'staff')) not null, "internal" boolean not null default false, "author_id" text not null, "author_name" text not null, "body" text not null, "request_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "support_message_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_support_message_request_id" ON "support_message" ("request_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_support_message_deleted_at" ON "support_message" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_support_message_request_id_created_at" ON "support_message" ("request_id", "created_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "support_message" add constraint "support_message_request_id_foreign" foreign key ("request_id") references "support_request" ("id") on update cascade on delete cascade;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "support_message" cascade;`)
    this.addSql(`drop table if exists "support_request" cascade;`)
  }
}
