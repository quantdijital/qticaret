import { z } from "@medusajs/framework/zod"
import { RUN_KINDS } from "../../migration/kinds"
import { ANY_SOURCE_REFRESH, REFRESH_KINDS } from "../../migration/refresh"
import { WOOCOMMERCE_RUN_FIELDS } from "../../migration/woocommerce-run"

/** The name an uploaded migration file is stored under; the job reads no other file. */
export const MIGRATION_FILE_PREFIX = "migration-bundle-"
/** The name an uploaded customer sheet is stored under (F14.3). */
export const CUSTOMER_FILE_PREFIX = "migration-customers-"
/** The name an uploaded WordPress export is stored under (adr/0042 Ek 2026-11-03). */
export const WORDPRESS_FILE_PREFIX = "migration-wordpress-"
/** A product category address base the owner names (`/urun-kategori/`): a path of one segment or none. */
export const CATEGORY_BASE = /^\/?(?:[a-z0-9-]{1,60}\/?)?$/

const shared = {
  mode: z.enum(["check", "apply"]),
  // The owner's parcel for a product without measurements: grams and cm
  defaults: z
    .object({
      weight: z.number().positive().max(1_000_000),
      length: z.number().positive().max(10_000),
      width: z.number().positive().max(10_000),
      height: z.number().positive().max(10_000),
    })
    .strict()
    .nullable()
    .default(null),
  // adr/0042 Ek 2026-11-27: what to move; none named, everything (what they need is added)
  kinds: z.array(z.enum(RUN_KINDS)).max(RUN_KINDS.length).default([]),
  // adr/0055, adr/0042 Ek 2026-11-27: only this one completion of what runs moved before
  refresh: z.array(z.enum(REFRESH_KINDS)).max(1).default([]),
}

const storedFile = (prefix: string) =>
  z
    .string()
    .min(1)
    .max(512)
    .refine((id) => id.includes(prefix))

const sources = z.discriminatedUnion("source", [
  z
    .object({
      source: z.literal("bundle"),
      source_file_id: storedFile(MIGRATION_FILE_PREFIX),
      ...shared,
    })
    .strict(),
  // The store and its account are the connected one's (integration-credentials), never the input's
  z.object({ source: z.literal("shopify"), ...shared }).strict(),
  // The old platform's customer list (F14.3), a sheet stored as a bundle is
  z
    .object({
      source: z.literal("customers"),
      source_file_id: storedFile(CUSTOMER_FILE_PREFIX),
      ...shared,
    })
    .strict(),
  // A WordPress site's export (WXR): its catalogue, blog and pages, the authors' and commenters' names
  z
    .object({
      source: z.literal("wordpress"),
      source_file_id: storedFile(WORDPRESS_FILE_PREFIX),
      category_base: z.string().max(64).regex(CATEGORY_BASE).nullable().default(null),
      ...shared,
    })
    .strict(),
  // A WooCommerce site's customers and orders through the connected read-only key (adr/0042):
  // the site and the key are the account's, never the input's; only what it reads can be chosen
  z.object({ ...shared, ...WOOCOMMERCE_RUN_FIELDS }).strict(),
  // The old site's product feed (F14.3), fetched under the SSRF rules
  z
    .object({
      source: z.literal("feed"),
      feed_url: z.url({ protocol: /^https?$/ }).max(2048),
      ...shared,
    })
    .strict(),
])

/** A completion other than the products' pictures needs a WordPress export (refresh.ts). */
export const migrationRunInput = sources.superRefine((values, ctx) => {
  const [only] = values.refresh
  if (
    only &&
    !(ANY_SOURCE_REFRESH as readonly string[]).includes(only) &&
    values.source !== "wordpress"
  ) {
    ctx.addIssue({ code: "custom", path: ["refresh"], message: "migration.refresh_wordpress_only" })
  }
})

/** What a `migration.run` job is asked: kept with it, so a run stopped half-way can start again. */
export type MigrationRunInput = z.infer<typeof migrationRunInput>
