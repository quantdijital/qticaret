import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { translationCompleteness } from "../../lib/translations"
import type { TranslationModelSpec } from "../../lib/translations"
import { servedTranslations } from "../translations/store-reads"
import type { Row } from "../translations/target"

/**
 * A feed's products in another storefront language (docs/24 §3 C9, §7
 * K10, K22): only those complete there, with that language's texts, and
 * never a Turkish one standing in. Complete means what the Store API
 * serves: the core product's English (Medusa Translation: its title, and
 * its description when the Turkish has one; each variant's title when it
 * has several) and, when the product has its own texts (adr/0055), their
 * approved, complete language row. A variant's options are Turkish values
 * the language has no copy of: the language's items name no colour or size.
 */

/** Medusa's core texts a product must have in the language (those the source fills). */
export const CORE_PRODUCT_SPEC: TranslationModelSpec = {
  fields: ["title", "description"],
  required: ["title", "description"],
}

/** A row of the feed's product read, as far as the language needs it. */
export interface LocaleSourceRow {
  id: string
  title: string
  description?: string | null
  variants?: ({ id: string; title?: string | null; options?: unknown } | null)[] | null
  product_extension?: { id?: string; summary_doc?: unknown; description_doc?: unknown } | null
}

/** Medusa Translation rows (`reference`, `reference_id`, `locale_code`, `translations`). */
interface CoreTranslationService {
  listTranslations(
    filters: { reference: string; reference_id: string[]; locale_code: string },
    config: { select: string[]; take: null }
  ): Promise<{ reference_id: string; translations?: Record<string, unknown> | null }[]>
}

/** The core records' texts in `locale`, by id: Medusa keeps no review state, so none is asked. */
export async function coreTranslations(
  container: Pick<MedusaContainer, "resolve">,
  reference: "product" | "product_variant" | "product_category",
  ids: readonly string[],
  locale: string
): Promise<Map<string, Record<string, unknown>>> {
  if (ids.length === 0) {
    return new Map()
  }
  const rows = await container
    .resolve<CoreTranslationService>(Modules.TRANSLATION)
    .listTranslations(
      { reference, reference_id: [...ids], locale_code: locale },
      { select: ["reference_id", "translations"], take: null }
    )
  return new Map(rows.map((row) => [row.reference_id, row.translations ?? {}]))
}

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null

/** What a product says in the language: its core texts, its variants' and its own texts' row. */
export interface LocaleTexts {
  product: Record<string, unknown> | undefined
  variants: ReadonlyMap<string, Record<string, unknown>>
  /** Its own texts' approved, complete row; none when it has no such row. */
  extension: Row | undefined
}

/**
 * The row in the language, or null when the product is not complete there:
 * its title, description, variant titles and short description replaced,
 * its variants' options dropped. Everything else (prices, codes, images,
 * stock) is the product's own.
 */
export function inLocale<T extends LocaleSourceRow>(row: T, texts: LocaleTexts): T | null {
  const core = translationCompleteness(CORE_PRODUCT_SPEC, row as unknown as Row, {
    ...texts.product,
    // Medusa's own rows have no review state: one there is the shop's
    translation_status: "approved",
  })
  if (!texts.product || !core.complete) {
    return null
  }
  // The Store API's rule: a product with its own texts is there only with their language row
  if (row.product_extension?.id && !texts.extension) {
    return null
  }
  const variants = (row.variants ?? []).filter((variant) => variant !== null)
  const several = variants.length > 1
  const titled = variants.map((variant) => {
    const own = text(texts.variants.get(variant.id)?.["title"])
    // One variant's title is not in its item (`feedItemsOf`); several name theirs
    return several && text(variant.title) && !own ? null : { ...variant, title: own, options: [] }
  })
  if (titled.some((variant) => variant === null)) {
    return null
  }
  return {
    ...row,
    title: text(texts.product["title"]) ?? "",
    description: text(texts.product["description"]),
    variants: titled,
    ...(row.product_extension
      ? {
          product_extension: {
            ...row.product_extension,
            summary_doc: texts.extension?.["summary_doc"] ?? null,
            description_doc: texts.extension?.["description_doc"] ?? null,
          },
        }
      : {}),
  }
}

/** The rows complete in `locale`, in its texts; the others are left out. */
export async function rowsInLocale<T extends LocaleSourceRow>(
  container: Pick<MedusaContainer, "resolve">,
  rows: readonly T[],
  locale: string
): Promise<T[]> {
  const extensions = rows.flatMap((row) =>
    row.product_extension?.id ? [row.product_extension as Row] : []
  )
  const variantIds = rows.flatMap((row) =>
    (row.variants ?? []).flatMap((variant) => (variant ? [variant.id] : []))
  )
  const [products, variants, served] = await Promise.all([
    coreTranslations(
      container,
      "product",
      rows.map((row) => row.id),
      locale
    ),
    coreTranslations(container, "product_variant", variantIds, locale),
    servedTranslations(container, "product_extension", extensions, locale),
  ])
  return rows.flatMap((row) => {
    const extensionId = row.product_extension?.id
    const translated = inLocale(row, {
      product: products.get(row.id),
      variants,
      extension: extensionId ? served.get(extensionId) : undefined,
    })
    return translated ? [translated] : []
  })
}

/** The categories' names in `locale`, by id: only those it has. */
export async function categoryNamesIn(
  container: Pick<MedusaContainer, "resolve">,
  ids: readonly string[],
  locale: string
): Promise<Map<string, string>> {
  const rows = await coreTranslations(container, "product_category", ids, locale)
  const names = new Map<string, string>()
  for (const [id, fields] of rows) {
    const name = text(fields["name"])
    if (name) {
      names.set(id, name)
    }
  }
  return names
}
