import type { MedusaContainer } from "@medusajs/framework/types"
import type { SeoSubject } from "../../lib/seo/resolve"
import { CATALOG_ENTITY_TYPES } from "../catalog/entity-paths"
import { servedTranslations } from "../translations/store-reads"
import { coreTranslations } from "./core-translations"
import { overridesIn, trailIn } from "./payload-language"
import { listingItems, rowOf } from "./payload-sources"

/**
 * The listing records' `seo` subjects in another language (docs/24 §3 C8,
 * K22), as `payload-language.ts` builds a category's: the Turkish subject's
 * language-free parts (images, robots) kept, its words taken from the
 * language's rows, a text the language lacks left out (the description then
 * the language's listing sentence), its products the ones whole there by
 * their own titles. The index gate (`isOpenRecord`) measured the record whole
 * before this is asked; a row gone since leaves the name empty, never Turkish.
 */

type Container = Pick<MedusaContainer, "resolve">

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

/** The language's own SEO fields, the Turkish subject's robots (a landing's originality) kept. */
async function overridesOf(container: Container, subject: SeoSubject, locale: string) {
  const overrides = await overridesIn(container, subject.overrides, locale)
  return overrides && { ...overrides, robots_override: subject.overrides?.robots_override ?? null }
}

/** A collection's subject in the language: Medusa's translated title; its own text has no language rows yet. */
export async function collectionInLanguage(
  container: MedusaContainer,
  subject: SeoSubject,
  id: string,
  locale: string
): Promise<SeoSubject> {
  const [own, overrides, listing] = await Promise.all([
    coreTranslations(container, "product_collection", [id], locale),
    overridesOf(container, subject, locale),
    listingItems(
      container,
      { entity_type: CATALOG_ENTITY_TYPES.collection, entity_id: id },
      locale
    ),
  ])
  const name = text(own.get(id)?.["title"])
  return {
    ...subject,
    name,
    // collection_extension's language rows come with C4 part 2; the gate keeps a described one closed
    description: "",
    overrides,
    image: subject.image ? { ...subject.image, alt: name } : null,
    trail: [],
    listing,
  }
}

/** A brand's subject in the language: its approved whole row's name and plain text. */
export async function brandInLanguage(
  container: MedusaContainer,
  subject: SeoSubject,
  id: string,
  locale: string
): Promise<SeoSubject> {
  const [served, overrides, listing] = await Promise.all([
    servedTranslations(container, "brand", [{ id }], locale),
    overridesOf(container, subject, locale),
    listingItems(container, { entity_type: CATALOG_ENTITY_TYPES.brand, entity_id: id }, locale),
  ])
  const row = served.get(id)
  const name = text(row?.["name"])
  return {
    ...subject,
    name,
    description: text(row?.["description"]),
    overrides,
    image: subject.image ? { ...subject.image, alt: name } : null,
    trail: [],
    listing,
  }
}

/**
 * A facet landing page's subject in the language: its row's title and its
 * text's opening, its category's name and trail in the language (crumbs it
 * lacks left out), its originality's robots as in Turkish.
 */
export async function landingInLanguage(
  container: MedusaContainer,
  subject: SeoSubject,
  id: string,
  locale: string
): Promise<SeoSubject> {
  const landing = await rowOf<{ id: string; category_id: string }>(
    container,
    "landing_page",
    ["id", "category_id"],
    id
  )
  const category = landing
    ? await rowOf<{ id: string; mpath?: string | null }>(
        container,
        "product_category",
        ["id", "mpath"],
        landing.category_id
      )
    : null
  const trailIds = category ? (category.mpath ?? category.id).split(".").filter(Boolean) : []
  const [served, names, trail, overrides, listing] = await Promise.all([
    servedTranslations(container, "landing_page", [{ id }], locale),
    coreTranslations(container, "product_category", category ? [category.id] : [], locale),
    trailIn(container, trailIds, locale),
    overridesOf(container, subject, locale),
    listingItems(container, { entity_type: CATALOG_ENTITY_TYPES.landing, entity_id: id }, locale),
  ])
  const row = served.get(id)
  const categoryName = category ? text(names.get(category.id)?.["name"]) : ""
  return {
    ...subject,
    name: text(row?.["title"]),
    description: text(row?.["body_summary"]),
    tokens: { kategori: categoryName || null },
    overrides,
    image: subject.image ? { ...subject.image, alt: text(row?.["title"]) } : null,
    trail,
    listing,
  }
}
