import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const ERRORS_BEFORE = [
  "txt_missing",
  "txt_mismatch",
  "dns_unavailable",
  "expired",
  "txt_lost",
  "routing_missing",
  "routing_mismatch",
]
const ERRORS = [...ERRORS_BEFORE, "edge_pending", "edge_failed", "edge_unavailable"]

const check = (values: string[]) =>
  `alter table if exists "tenant_domain" add constraint "tenant_domain_verification_error_check" check ("verification_error" in (${values.map((each) => `'${each}'`).join(", ")}));`

/**
 * Cloudflare for SaaS (adr/0061 Ek 2026-12-11): a custom domain's custom
 * hostname (its id, hostname and certificate statuses, the TXT records
 * Cloudflare asks for) and the reasons it is not active yet. Expand only:
 * new nullable columns and a wider CHECK; the previous release ignores them.
 */
export class Migration20261211120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "tenant_domain" add column if not exists "edge_hostname_id" text null, add column if not exists "edge_status" text null, add column if not exists "edge_ssl_status" text null, add column if not exists "edge_records" jsonb null;`
    )
    this.addSql(
      `alter table if exists "tenant_domain" drop constraint if exists "tenant_domain_verification_error_check";`
    )
    this.addSql(check(ERRORS))
  }

  override async down(): Promise<void> {
    this.addSql(
      `update "tenant_domain" set "verification_error" = null where "verification_error" in ('edge_pending', 'edge_failed', 'edge_unavailable');`
    )
    this.addSql(
      `alter table if exists "tenant_domain" drop constraint if exists "tenant_domain_verification_error_check";`
    )
    this.addSql(check(ERRORS_BEFORE))
    this.addSql(
      `alter table if exists "tenant_domain" drop column if exists "edge_hostname_id", drop column if exists "edge_status", drop column if exists "edge_ssl_status", drop column if exists "edge_records";`
    )
  }
}
