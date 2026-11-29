import type { MedusaContainer } from "@medusajs/framework/types"
import { resolveSeoPayload } from "../../lib/seo/resolve"
import type { SeoPayload, SeoSubject } from "../../lib/seo/resolve"
import { CATALOG_LOCALE, storefrontPathIn } from "../../lib/seo/locales"
import type { UrlOwner } from "../../modules/url-registry/validation"
import { COLLECTION_EXTENSION_FIELDS } from "../catalog/collection-fields"
import type { CollectionExtensionRow } from "../catalog/collection-fields"
import { CATALOG_ENTITY_TYPES } from "../catalog/entity-paths"
import { contentSubject, landingSubject } from "./payload-content"
import { authorIn, termIn } from "./payload-language-blog"
import { SALE_LISTING } from "../pricing/sale-products"
import { saleSubject } from "./sale-page"
import {
  SEO_FIELDS,
  alternatesOf,
  imageOf,
  listingItems,
  rowOf,
  shopOf,
  trailOf,
} from "./payload-sources"
import type { CategoryRow, SeoMetaRow } from "./payload-sources"
import { categoryInLanguage, postInLanguage } from "./payload-language"
import { postAuthorIn } from "./payload-post-author"
import {
  brandInLanguage,
  collectionInLanguage,
  landingInLanguage,
} from "./payload-language-listing"
import { productSubject } from "./payload-product"

export { shippingFactsOf } from "./payload-product"

/**
 * Loads what a page's `seo` object needs (adr/0015) and builds it with
 * `lib/seo/resolve`: the record, its own SEO fields, the shop's settings,
 * its trail of categories and its share image.
 */

async function categorySubject(
  container: MedusaContainer,
  id: string,
  path: string,
  locale: string = CATALOG_LOCALE
) {
  const category = await rowOf<CategoryRow>(
    container,
    "product_category",
    ["id", "name", "description", "mpath", ...SEO_FIELDS],
    id
  )
  if (!category) {
    return null
  }
  const subject: SeoSubject = {
    kind: "category",
    path,
    name: category.name,
    description: category.description ?? "",
    tokens: {},
    overrides: category.seo_meta ?? null,
    image: await imageOf(container, category.seo_meta, null),
    trail: await trailOf(container, category, false),
    listing: await listingItems(container, {
      entity_type: CATALOG_ENTITY_TYPES.category,
      entity_id: id,
    }),
  }
  return locale === CATALOG_LOCALE
    ? subject
    : categoryInLanguage(
        container,
        subject,
        {
          id,
          ancestorIds: (category.mpath ?? category.id).split(".").slice(0, -1),
          seo: category.seo_meta ?? null,
        },
        locale
      )
}

// A blog post or content page in another language: its language row's words (`postInLanguage`)
async function postSubject(container: MedusaContainer, id: string, path: string, locale: string) {
  const subject = await contentSubject(container, id, path)
  if (!subject || locale === CATALOG_LOCALE) {
    return subject
  }
  // Its author linked to their page there only while the gate holds it open (`postAuthorIn`)
  const [inLanguage, author] = await Promise.all([
    postInLanguage(container, subject, { id, seo: subject.overrides }, locale),
    postAuthorIn(container, id, subject.article?.author, locale),
  ])
  return inLanguage?.article
    ? { ...inLanguage, article: { ...inLanguage.article, author } }
    : inLanguage
}

async function collectionSubject(
  container: MedusaContainer,
  id: string,
  path: string,
  locale: string = CATALOG_LOCALE
) {
  const collection = await rowOf<{
    id: string
    title: string
    seo_meta?: SeoMetaRow | null
    collection_extension?: CollectionExtensionRow | null
  }>(
    container,
    "product_collection",
    ["id", "title", ...COLLECTION_EXTENSION_FIELDS, ...SEO_FIELDS],
    id
  )
  if (!collection) {
    return null
  }
  // Its text and picture are its own row's: the description's and the share image's fallbacks
  const own = collection.collection_extension ?? null
  const subject: SeoSubject = {
    kind: "collection",
    path,
    name: collection.title,
    description: own?.description ?? "",
    tokens: {},
    overrides: collection.seo_meta ?? null,
    image: await imageOf(container, collection.seo_meta, own?.image_url ?? null),
    trail: [],
    listing: await listingItems(container, {
      entity_type: CATALOG_ENTITY_TYPES.collection,
      entity_id: id,
    }),
  }
  return locale === CATALOG_LOCALE ? subject : collectionInLanguage(container, subject, id, locale)
}

async function brandSubject(
  container: MedusaContainer,
  id: string,
  path: string,
  locale: string = CATALOG_LOCALE
) {
  const brand = await rowOf<{
    id: string
    name: string
    description?: string | null
    logo_url?: string | null
    seo_meta?: SeoMetaRow | null
  }>(container, "brand", ["id", "name", "description", "logo_url", ...SEO_FIELDS], id)
  if (!brand) {
    return null
  }
  const subject: SeoSubject = {
    kind: "brand",
    path,
    name: brand.name,
    description: brand.description ?? "",
    tokens: {},
    overrides: brand.seo_meta ?? null,
    image: await imageOf(container, brand.seo_meta, brand.logo_url),
    trail: [],
    listing: await listingItems(container, {
      entity_type: CATALOG_ENTITY_TYPES.brand,
      entity_id: id,
    }),
  }
  return locale === CATALOG_LOCALE ? subject : brandInLanguage(container, subject, id, locale)
}

// A facet landing page in another language takes its language row's words (`landingInLanguage`)
async function landingIn(container: MedusaContainer, id: string, path: string, locale: string) {
  const subject = await landingSubject(container, id, path)
  return subject && locale !== CATALOG_LOCALE
    ? landingInLanguage(container, subject, id, locale)
    : subject
}

const SUBJECTS: Readonly<
  Record<
    string,
    (
      container: MedusaContainer,
      id: string,
      path: string,
      locale: string
    ) => Promise<SeoSubject | null>
  >
> = {
  [CATALOG_ENTITY_TYPES.product]: productSubject,
  [CATALOG_ENTITY_TYPES.category]: categorySubject,
  [CATALOG_ENTITY_TYPES.collection]: collectionSubject,
  [CATALOG_ENTITY_TYPES.brand]: brandSubject,
  [CATALOG_ENTITY_TYPES.page]: postSubject,
  [CATALOG_ENTITY_TYPES.post]: postSubject,
  [CATALOG_ENTITY_TYPES.landing]: landingIn,
  // A blog archive or author in another language takes its language row's words
  [CATALOG_ENTITY_TYPES.post_category]: termIn,
  [CATALOG_ENTITY_TYPES.post_tag]: termIn,
  [CATALOG_ENTITY_TYPES.post_author]: authorIn,
  [SALE_LISTING]: saleSubject,
}

/**
 * The `seo` object of a live page at registry `path` in `locale`, or null
 * for a kind without one: its canonical the page's own address in that
 * language, its hreflang the record's other published languages (B-5).
 */
export async function seoPayloadFor(
  container: MedusaContainer,
  owner: UrlOwner,
  path: string,
  locale: string = CATALOG_LOCALE
): Promise<SeoPayload | null> {
  const load = Object.hasOwn(SUBJECTS, owner.entity_type) ? SUBJECTS[owner.entity_type] : undefined
  if (!load) {
    return null
  }
  const [subject, shop] = await Promise.all([
    load(container, owner.entity_id, storefrontPathIn(locale, path), locale),
    shopOf(container),
  ])
  if (!subject) {
    return null
  }
  // No query while the shop names no language besides Turkish
  const alternates = await alternatesOf(container, owner, shop.locales ?? [])
  return resolveSeoPayload({ ...subject, locale, alternates }, shop)
}
