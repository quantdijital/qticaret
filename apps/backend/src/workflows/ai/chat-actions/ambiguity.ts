import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { readProductBoard } from "../../../api/admin/product-board/read"
import type { AssistantLocale } from "../../../lib/ai/assistant/tools/types"
import { typeWord } from "../../../lib/ai/chat/actions/choices"
import type { Choice } from "../../../lib/ai/chat/actions/choices"
import { BRANDS_MODULE } from "../../../modules/brands"
import type BrandsModuleService from "../../../modules/brands/service"

/**
 * A name the model gave for a category, collection, tag or brand
 * (adr/0093 Ek "Belirsiz adlar"): found by its id when the model passes
 * one back from the choices, else by name, letter case aside. A name
 * that fits several records of its kind, or the same name on a record
 * of another kind (a category and a collection both "Çakı"), is never
 * picked: it comes back `ambiguous` with each record, what tells them
 * apart (its products, the category above it), for the person to choose.
 */

export type NamedType = "category" | "collection" | "tag" | "brand"

export interface Named {
  id: string
  label: string
}

export type NameResult =
  { ok: true; named: Named } | { ok: false; error: string; hint: string; choices?: Choice[] }

const QUERIED = {
  category: { entity: "product_category", field: "name" },
  collection: { entity: "product_collection", field: "title" },
  tag: { entity: "product_tag", field: "value" },
} as const

const PREFIX: Readonly<Record<NamedType, string>> = {
  category: "pcat_",
  collection: "pcol_",
  tag: "ptag_",
  brand: "brand_",
}

/** Whether the value is one of this kind's ids, as the choices gave it. */
export const isIdOf = (type: NamedType, value: string): boolean =>
  value.startsWith(PREFIX[type]) && /^[a-z]+_[0-9A-Za-z]{10,60}$/.test(value)

export const fold = (text: string): string =>
  text.toLocaleLowerCase("tr").replace(/\s+/g, " ").trim()

/** Every record of the kind, with its name (at most 2000). */
export async function recordsOf(
  container: MedusaContainer,
  type: NamedType
): Promise<(Named & { parent?: string })[]> {
  if (type === "brand") {
    const brands = await container
      .resolve<BrandsModuleService>(BRANDS_MODULE)
      .listBrands({}, { take: 2000, select: ["id", "name"] })
    return brands.map((brand) => ({ id: brand.id, label: brand.name }))
  }
  const { entity, field } = QUERIED[type]
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity,
    fields: ["id", field, ...(type === "category" ? ["parent_category.name"] : [])],
    pagination: { take: 2000, skip: 0 },
  })
  return (data as Record<string, unknown>[]).map((row) => {
    const parent = (row["parent_category"] as { name?: unknown } | null | undefined)?.name
    return {
      id: String(row["id"]),
      label: typeof row[field] === "string" ? row[field] : "",
      ...(typeof parent === "string" ? { parent } : {}),
    }
  })
}

const DETAIL = {
  products: { tr: "{n} ürün", en: "{n} products" },
  under: { tr: "{p} altında", en: "under {p}" },
} as const

/** How many products a record holds: what tells two of one name apart. */
async function productCount(
  container: MedusaContainer,
  type: NamedType,
  id: string
): Promise<number> {
  if (type === "category" || type === "brand") {
    const board = await readProductBoard(container, {
      ...(type === "category" ? { category_id: id } : { brand_id: id }),
      order: "-updated_at",
      offset: 0,
      limit: 1,
    })
    return board.count
  }
  const { metadata } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id"],
    filters: type === "collection" ? { collection_id: [id] } : { tags: { id: [id] } },
    pagination: { take: 1, skip: 0 },
  })
  return metadata?.count ?? 0
}

/** The card's scope for a record: its kind, name and products ("Kategori: Çakı (42 ürün)"). */
export async function scopeLine(
  container: MedusaContainer,
  type: NamedType,
  found: Named,
  locale: AssistantLocale
): Promise<string> {
  const count = await productCount(container, type, found.id)
  return `${typeWord(type, locale)}: ${found.label} (${DETAIL.products[locale].replace("{n}", String(count))})`
}

/** The candidates as choices, each with what tells it apart. */
export async function choicesOf(
  container: MedusaContainer,
  found: readonly { type: NamedType; row: Named & { parent?: string } }[],
  locale: AssistantLocale
): Promise<Choice[]> {
  return await Promise.all(
    found.slice(0, 6).map(async ({ type, row }) => {
      const count = await productCount(container, type, row.id)
      return {
        type,
        id: row.id,
        name: row.label,
        detail: [
          DETAIL.products[locale].replace("{n}", String(count)),
          ...(row.parent === undefined ? [] : [DETAIL.under[locale].replace("{p}", row.parent)]),
        ].join(" · "),
      }
    })
  )
}

const ALL_TYPES: readonly NamedType[] = ["category", "collection", "tag", "brand"]

/**
 * The record a name (or an id from the choices) means. `across`: the
 * name must also not be another kind's (a product target, where the
 * kind is the model's reading of the person's words).
 */
export async function nameOf(
  container: MedusaContainer,
  type: NamedType,
  wanted: string,
  options: { across?: boolean; locale?: AssistantLocale } = {}
): Promise<NameResult> {
  const locale = options.locale ?? "tr"
  const rows = await recordsOf(container, type)
  if (isIdOf(type, wanted)) {
    const row = rows.find((each) => each.id === wanted)
    return row === undefined
      ? { ok: false, error: `${type}_not_found`, hint: `No ${type} has this id.` }
      : { ok: true, named: row }
  }
  const exact = rows.filter((row) => fold(row.label) === fold(wanted))
  const found =
    exact.length > 0 ? exact : rows.filter((row) => fold(row.label).includes(fold(wanted)))
  if (found.length === 0) {
    return { ok: false, error: `${type}_not_found`, hint: `No ${type} is named so.` }
  }
  const others =
    options.across === true && found.length === 1 && exact.length === 1
      ? await sameNameElsewhere(container, type, wanted)
      : []
  const [only] = found
  if (found.length === 1 && others.length === 0 && only !== undefined) {
    return { ok: true, named: only }
  }
  return {
    ok: false,
    error: "ambiguous",
    hint: "Several records fit this name. Do not pick one: ask the person which one in one short sentence (they see the candidates as buttons); then use the chosen one's id.",
    choices: await choicesOf(
      container,
      [...found.map((row) => ({ type, row })), ...others],
      locale
    ),
  }
}

/** Records of the other kinds that carry exactly this name. */
async function sameNameElsewhere(
  container: MedusaContainer,
  type: NamedType,
  wanted: string
): Promise<{ type: NamedType; row: Named & { parent?: string } }[]> {
  const kinds = ALL_TYPES.filter((each) => each !== type)
  const lists = await Promise.all(kinds.map((each) => recordsOf(container, each)))
  return kinds.flatMap((each, at) =>
    (lists[at] ?? [])
      .filter((row) => fold(row.label) === fold(wanted))
      .map((row) => ({ type: each, row }))
  )
}

const PRODUCT_STATUS = {
  published: { tr: "Yayında", en: "Published" },
  draft: { tr: "Taslak", en: "Draft" },
} as const

/**
 * Products found that share a title, as choices told apart by SKU and
 * status; `only`: every product found carries the one title (the person
 * named one product and several fit it).
 */
export function sameTitles(
  rows: readonly { id: string; title: string; status: string; sku: string | null }[],
  locale: AssistantLocale
): { only: boolean; choices: Choice[] } {
  const groups = new Map<string, typeof rows>()
  for (const row of rows) {
    const key = fold(row.title)
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  const twins = [...groups.values()].filter((group) => group.length > 1).flat()
  const choices = twins.slice(0, 6).map((row) => ({
    type: "product" as const,
    id: row.id,
    name: row.title,
    detail: [
      ...(row.sku === null ? [] : [`SKU ${row.sku}`]),
      row.status === "published" || row.status === "draft"
        ? PRODUCT_STATUS[row.status][locale]
        : row.status,
    ].join(" · "),
  }))
  return { only: groups.size === 1 && twins.length > 1, choices }
}
