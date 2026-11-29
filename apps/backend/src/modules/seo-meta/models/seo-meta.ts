import { model } from "@medusajs/framework/utils"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import { TRANSLATION_STATUSES } from "../../../lib/translations/status"

/** The pages that carry their own SEO fields (docs/13 §1); brand and content modules link later. */
export const SEO_ENTITY_TYPES = [
  "product",
  "category",
  "collection",
  "brand",
  "page",
  "post",
  "landing",
  // Blog categories and tags (adr/0019 ek 2026-11-03)
  "post_category",
  "post_tag",
  // Blog authors' pages (adr/0060)
  "post_author",
] as const

/** A page's robots choice when it differs from what its state implies (docs/13 §5). */
export const ROBOTS_OVERRIDES = ["index_follow", "noindex_follow", "noindex_nofollow"] as const

/**
 * A page's SEO fields (adr/0015), linked one to one to the product,
 * category or collection; empty fields fall back to the shop's templates.
 * - `canonical_override`: a path on this site only;
 * - `og_image_override`: a file from the shop's own uploads (its id), with
 *   its alt text;
 * - `title_hash`, `description_hash`: the normalised text's hash, indexed,
 *   so a duplicate within the same page type is found without a scan.
 * The raw fields never reach the Store API (focus_keyword is marketing
 * data); the storefront gets the resolved payload (F3.4b).
 *
 * Languages (adr/0089): the linked row is the default language's, the
 * source (`locale` 'tr', no `source_id`). Another language's texts are a
 * sibling row hanging off it (`source_id`, one per language), never
 * linked, carrying only the translated fields (`TRANSLATION_MODELS`);
 * canonical, robots and the share image file stay on the source. Hashes
 * and their indexes are per language: a duplicate is within a language.
 */
export const SeoMeta = model
  .define("seo_meta", {
    id: model.id({ prefix: "seo" }).primaryKey(),
    entity_type: model.enum([...SEO_ENTITY_TYPES]),
    // Text, not an enum: a new language needs no migration (adr/0089 §8)
    locale: model.text().default(CATALOG_LOCALE),
    translation_status: model.enum([...TRANSLATION_STATUSES]).default("approved"),
    source: model.belongsTo(() => SeoMeta, { mappedBy: "translations" }).nullable(),
    translations: model.hasMany(() => SeoMeta, { mappedBy: "source" }),
    seo_title: model.text().nullable(),
    seo_description: model.text().nullable(),
    focus_keyword: model.text().nullable(),
    canonical_override: model.text().nullable(),
    robots_override: model.enum([...ROBOTS_OVERRIDES]).nullable(),
    og_image_override: model.text().nullable(),
    og_image_alt: model.text().nullable(),
    title_hash: model.text().nullable(),
    description_hash: model.text().nullable(),
  })
  .cascades({ delete: ["translations"] })
  .indexes([
    { on: ["entity_type", "locale", "title_hash"], where: "title_hash IS NOT NULL" },
    { on: ["entity_type", "locale", "description_hash"], where: "description_hash IS NOT NULL" },
    { on: ["source_id", "locale"], unique: true, where: "source_id IS NOT NULL" },
  ])
