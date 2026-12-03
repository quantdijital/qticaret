import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { readProductBoard } from "../../../api/admin/product-board/read"
import { PRODUCT_BOARD_MAX } from "../../../api/admin/product-board/validators"
import { STOCK_FILTERS } from "../../../lib/catalog/product-board"
import type { AssistantLocale } from "../../../lib/ai/assistant/tools/types"
import { suggestionProblems } from "../../../lib/ai/gate"
import { CHAT_TASK } from "../../../lib/ai/registry/assistant-tasks"
import { MAX_ACTION_TARGETS } from "../../../lib/ai/chat/actions/types"
import { BRANDS_MODULE } from "../../../modules/brands"
import type BrandsModuleService from "../../../modules/brands/service"

/**
 * Which products an action (or `find_products`) means (adr/0093 Ek
 * 2026-12-04): ids the model found, or the panel's own product list
 * filters (`readProductBoard`: search, state, a category and those below
 * it, a brand, where stock stands), with a collection and a tag. Names
 * are matched on the server, letter case aside; a name that fits none
 * or several is the model's to clear up. Never more than the cap: a
 * wider selection is refused with its count, so the card always shows
 * every product it touches.
 */

const name = z.string().trim().min(1).max(100)

export const ProductTarget = z
  .object({
    product_ids: z
      .array(z.string().regex(/^prod_[0-9A-Za-z]{1,60}$/))
      .min(1)
      .max(MAX_ACTION_TARGETS)
      .optional()
      .describe("Products by id, as find_products returned them."),
    search: z.string().trim().min(1).max(100).optional().describe("Words in the name or SKU."),
    category: name.optional().describe("A category's name; the categories below it count too."),
    brand: name.optional().describe("A brand's name."),
    collection: name.optional().describe("A collection's name."),
    tag: name.optional().describe("A tag's name."),
    status: z.enum(["published", "draft"]).optional(),
    stock: z.enum(STOCK_FILTERS).optional().describe("in: in stock; low: running low; out: none."),
    all: z.literal(true).optional().describe("Every product; only when the person said so."),
  })
  .strict()
export type ProductTarget = z.infer<typeof ProductTarget>

export type TargetResult =
  /** `wide`: every product of the shop (the card asks to confirm twice). */
  | { ok: true; ids: string[]; scope: string[]; wide: boolean }
  | { ok: false; error: string; hint?: string; candidates?: string[]; count?: number }

const fold = (text: string): string => text.toLocaleLowerCase("tr").replace(/\s+/g, " ").trim()

export interface Named {
  id: string
  label: string
}

/** The one row whose name is this (exactly, then as a part); an error when none or several. */
function pick(rows: readonly Named[], wanted: string, what: string): Named | TargetResult {
  const exact = rows.filter((row) => fold(row.label) === fold(wanted))
  const found =
    exact.length > 0 ? exact : rows.filter((row) => fold(row.label).includes(fold(wanted)))
  if (found.length === 1 && found[0] !== undefined) {
    return found[0]
  }
  return found.length === 0
    ? { ok: false, error: `${what}_not_found`, hint: `No ${what} is named so.` }
    : {
        ok: false,
        error: `${what}_ambiguous`,
        hint: `Several ${what}s match; ask the person which one.`,
        candidates: found.slice(0, 8).map((row) => row.label),
      }
}

export const isNamed = (value: Named | TargetResult): value is Named => "id" in value

export async function named(
  container: MedusaContainer,
  entity: "product_category" | "product_collection" | "product_tag",
  field: "name" | "title" | "value",
  wanted: string
): Promise<Named | TargetResult> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity,
    fields: ["id", field],
    pagination: { take: 2000, skip: 0 },
  })
  const rows = (data as Record<string, unknown>[]).map((row) => ({
    id: String(row["id"]),
    label: typeof row[field] === "string" ? row[field] : "",
  }))
  return pick(rows, wanted, entity.replace("product_", ""))
}

export async function brandNamed(container: MedusaContainer, wanted: string) {
  const brands = await container
    .resolve<BrandsModuleService>(BRANDS_MODULE)
    .listBrands({}, { take: 2000, select: ["id", "name"] })
  return pick(
    brands.map((brand) => ({ id: brand.id, label: brand.name })),
    wanted,
    "brand"
  )
}

/** Products linked to a collection or carrying a tag, with how many there are in all. */
async function linkedIds(
  container: MedusaContainer,
  filters: Record<string, unknown>
): Promise<{ ids: Set<string>; count: number }> {
  const { data, metadata } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id"],
    filters,
    pagination: { take: PRODUCT_BOARD_MAX, skip: 0 },
  })
  const ids = new Set((data as { id: string }[]).map((row) => row.id))
  return { ids, count: Math.max(ids.size, metadata?.count ?? 0) }
}

const tooMany = (count: number, cap: number): TargetResult => ({
  ok: false,
  error: "too_many_products",
  count,
  hint: `At most ${String(cap)} products in one action; narrow it down, or point to the bulk edit on the products screen.`,
})

const WORDS = {
  all: { tr: "Tüm ürünler", en: "All products" },
  picked: { tr: "Seçilen {n} ürün", en: "{n} chosen products" },
  published: { tr: "Yayında olanlar", en: "Published ones" },
  draft: { tr: "Taslaklar", en: "Drafts" },
  in: { tr: "Stokta olanlar", en: "In stock" },
  low: { tr: "Stoğu azalanlar", en: "Running low" },
  out: { tr: "Stoğu bitenler", en: "Out of stock" },
} as const
const word = (key: string, locale: AssistantLocale): string =>
  Object.hasOwn(WORDS, key) ? WORDS[key as keyof typeof WORDS][locale] : key

/**
 * The products a target means, at most `cap`; refused past it with the
 * count. A selection read only in part (a collection or tag wider than
 * one page of the list) is refused too: the card never holds a silently
 * partial set. The model's search words pass the chat's gate before they
 * reach the card.
 */
export async function resolveProducts(
  container: MedusaContainer,
  target: ProductTarget,
  cap: number = MAX_ACTION_TARGETS,
  locale: AssistantLocale = "tr"
): Promise<TargetResult> {
  const keys = Object.keys(target)
  if (keys.length === 0) {
    return { ok: false, error: "no_target", hint: "Name the products: ids or filters, or all." }
  }
  if (target.product_ids !== undefined) {
    if (keys.length > 1) {
      return { ok: false, error: "ids_with_filters", hint: "Give either product_ids or filters." }
    }
    const ids = [...new Set(target.product_ids)]
    return {
      ok: true,
      ids,
      scope: [word("picked", locale).replace("{n}", String(ids.length))],
      wide: false,
    }
  }
  if (target.search !== undefined && suggestionProblems(CHAT_TASK, target.search).length > 0) {
    return { ok: false, error: "text_refused", hint: "Search with plain words only." }
  }
  const scope: string[] = target.all === true && keys.length === 1 ? [word("all", locale)] : []
  let categoryId: string | undefined
  let brandId: string | undefined
  const narrow: Set<string>[] = []
  if (target.category !== undefined) {
    const found = await named(container, "product_category", "name", target.category)
    if (!isNamed(found)) {
      return found
    }
    categoryId = found.id
    scope.push(found.label)
  }
  if (target.brand !== undefined) {
    const found = await brandNamed(container, target.brand)
    if (!isNamed(found)) {
      return found
    }
    brandId = found.id
    scope.push(found.label)
  }
  if (target.collection !== undefined) {
    const found = await named(container, "product_collection", "title", target.collection)
    if (!isNamed(found)) {
      return found
    }
    const linked = await linkedIds(container, { collection_id: [found.id] })
    if (linked.count > linked.ids.size) {
      return tooMany(linked.count, cap)
    }
    narrow.push(linked.ids)
    scope.push(found.label)
  }
  if (target.tag !== undefined) {
    const found = await named(container, "product_tag", "value", target.tag)
    if (!isNamed(found)) {
      return found
    }
    const linked = await linkedIds(container, { tags: { id: [found.id] } })
    if (linked.count > linked.ids.size) {
      return tooMany(linked.count, cap)
    }
    narrow.push(linked.ids)
    scope.push(`#${found.label}`)
  }
  if (target.search !== undefined) {
    scope.push(`“${target.search}”`)
  }
  if (target.status !== undefined) {
    scope.push(word(target.status, locale))
  }
  if (target.stock !== undefined) {
    scope.push(word(target.stock, locale))
  }
  const board = await readProductBoard(container, {
    ...(target.search === undefined ? {} : { q: target.search }),
    ...(target.status === undefined ? {} : { status: target.status }),
    ...(categoryId === undefined ? {} : { category_id: categoryId }),
    ...(brandId === undefined ? {} : { brand_id: brandId }),
    ...(target.stock === undefined ? {} : { stock: target.stock }),
    order: "-updated_at",
    offset: 0,
    limit: PRODUCT_BOARD_MAX,
  })
  // The list read in part: an intersection with it could miss products, so it is not made
  if (narrow.length > 0 && board.count > board.ids.length) {
    return tooMany(board.count, cap)
  }
  const ids = board.ids.filter((id) => narrow.every((set) => set.has(id)))
  const count = narrow.length === 0 ? board.count : ids.length
  if (count === 0) {
    return { ok: false, error: "no_products", hint: "No product matches; say so to the person." }
  }
  if (count > cap) {
    return tooMany(count, cap)
  }
  return {
    ok: true,
    ids: ids.slice(0, cap),
    scope,
    wide: target.all === true && keys.length === 1,
  }
}
