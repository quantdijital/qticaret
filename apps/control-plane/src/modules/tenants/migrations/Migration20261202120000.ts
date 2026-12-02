import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The shop code (adr/0091, addendum 2026-12-02 §4.2, §4.5, §5).
 *
 * 1. A code is never handed on: `IDX_tenant_slug_ever` covers every row, a
 *    soft-deleted shop's too (written by hand like `IDX_tenant_shop_no_ever`:
 *    Medusa's DML adds `WHERE deleted_at IS NULL` to the model's indexes).
 *    Should a live shop already share its slug with a deleted row, the
 *    migration stops and names the slugs rather than pick a winner: nothing
 *    is renamed behind the owners' back (development data only; nothing is
 *    live). A slug ending in `-vitrin` (now refused: it is another shop's
 *    storefront name) stops it the same way. A slug that only became a
 *    reserved name stays: adding a name never moves a shop.
 * 2. `<slug>.<platform>` becomes the shop's panel, so the recorded
 *    `platform_subdomain` domain moves to the fallback storefront's host
 *    with no storefront domain set: `<slug>-vitrin.<platform>`. Only rows
 *    still in the old form move; run again, it changes nothing. A new name
 *    already held by another live row stops the migration too.
 *
 * Expand only (docs/10): a new index and rewritten host names, no column
 * dropped or narrowed. The previous release, running while this one rolls
 * out, would not meet the new index (its check ignored deleted rows, but
 * no code soft-deletes a shop today: removals are hard deletes) and a shop
 * it makes meanwhile keeps the old host form; no control plane is deployed
 * yet, so that window does not exist.
 */
export class Migration20261202120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      DO $$
      DECLARE
        reused text;
      BEGIN
        SELECT string_agg(slug, ', ' ORDER BY slug) INTO reused FROM (
          SELECT slug FROM "tenant" GROUP BY slug HAVING count(*) > 1
        ) AS twice;
        IF reused IS NOT NULL THEN
          RAISE EXCEPTION 'tenant slugs used by more than one row (a deleted shop''s too): %; resolve by hand before IDX_tenant_slug_ever', reused;
        END IF;
        SELECT string_agg(slug, ', ' ORDER BY slug) INTO reused FROM "tenant" WHERE slug LIKE '%-vitrin';
        IF reused IS NOT NULL THEN
          RAISE EXCEPTION 'tenant slugs ending in -vitrin (another shop''s storefront name): %; resolve by hand', reused;
        END IF;
      END $$;
    `)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tenant_slug_ever" ON "tenant" ("slug");`)
    this.addSql(`
      DO $$
      DECLARE
        clash text;
      BEGIN
        SELECT string_agg(moved.hostname, ', ') INTO clash
          FROM (
            SELECT t.slug || '-vitrin.' || substr(d.hostname, length(t.slug) + 2) AS hostname
              FROM "tenant_domain" d JOIN "tenant" t ON t.id = d.tenant_id
             WHERE d.kind = 'platform_subdomain' AND d.deleted_at IS NULL
               AND starts_with(d.hostname, t.slug || '.')
          ) AS moved
          JOIN "tenant_domain" other
            ON other.hostname = moved.hostname AND other.deleted_at IS NULL;
        IF clash IS NOT NULL THEN
          RAISE EXCEPTION 'fallback storefront host names already held: %; resolve by hand', clash;
        END IF;
      END $$;
    `)
    this.addSql(`
      UPDATE "tenant_domain" d
         SET hostname = t.slug || '-vitrin.' || substr(d.hostname, length(t.slug) + 2),
             updated_at = now()
        FROM "tenant" t
       WHERE t.id = d.tenant_id AND d.kind = 'platform_subdomain' AND d.deleted_at IS NULL
         AND starts_with(d.hostname, t.slug || '.');
    `)
  }

  /**
   * Undone, the index goes and the hosts return to `<slug>.<platform>`
   * (the previous release's form), only those in the `-vitrin` form; a
   * host under a storefront domain set later is that work's to undo.
   */
  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_tenant_slug_ever";`)
    this.addSql(`
      UPDATE "tenant_domain" d
         SET hostname = t.slug || '.' || substr(d.hostname, length(t.slug) + 9),
             updated_at = now()
        FROM "tenant" t
       WHERE t.id = d.tenant_id AND d.kind = 'platform_subdomain' AND d.deleted_at IS NULL
         AND starts_with(d.hostname, t.slug || '-vitrin.');
    `)
  }
}
