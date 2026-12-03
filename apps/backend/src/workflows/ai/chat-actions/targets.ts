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
import type { Choice } from "../../../lib/ai/chat/actions/choices"
import { nameOf, scopeLine } from "./ambiguity"
import type { Named, NamedType } from "./ambiguity"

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
    category: name
      .optional()
      .describe(
        "A category's name (or its pcat_ id from the choices); the categories below it count too."
      ),
    brand: name.optional().describe("A brand's name (or its brand_ id from the choices)."),
    collection: name.optional().describe("A collection's name (or its pcol_ id from the choices)."),
    tag: name.optional().describe("A tag's name (or its ptag_ id from the choices)."),
    status: z.enum(["published", "draft"]).optional(),
    stock: z.enum(STOCK_FILTERS).optional().describe("in: in stock; low: running low; out: none."),
    all: z.literal(true).optional().describe("Every product; only when the person said so."),
  })
  .strict()
export type ProductTarget = z.infer<typeof ProductTarget>

export type TargetResult =
  /** `wide`: every product of the shop (the card asks to confirm twice). */
  | { ok: true; ids: string[]; scope: string[]; wide: boolean }
  | {
      ok: false
      error: string
      hint?: string
      candidates?: string[]
      choices?: Choice[]
      count?: number
    }

export type { Named }

export const isNamed = (value: Named | TargetResult): value is Named => "id" in value

const ENTITY_TYPES = {
  product_category: "category",
  product_collection: "collection",
  product_tag: "tag",
} as const

/** A category, collection or tag by its name or its id (`ambiguity.ts`). */
export async function named(
  container: MedusaContainer,
  entity: keyof typeof ENTITY_TYPES,
  _field: "name" | "title" | "value",
  wanted: string,
  options: { across?: boolean; locale?: AssistantLocale } = {}
): Promise<Named | TargetResult> {
  const found = await nameOf(container, ENTITY_TYPES[entity], wanted, options)
  return found.ok ? found.named : found
}

export async function brandNamed(
  container: MedusaContainer,
  wanted: string,
  options: { across?: boolean; locale?: AssistantLocale } = {}
): Promise<Named | TargetResult> {
  const found = await nameOf(container, "brand", wanted, options)
  return found.ok ? found.named : found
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
  const across = { across: true, locale }
  // The card names each record with its kind and its products: "Kategori: Çakı (42 ürün)"
  const scoped = async (type: NamedType, found: Named) =>
    scope.push(await scopeLine(container, type, found, locale))
  let categoryId: string | undefined
  let brandId: string | undefined
  const narrow: Set<string>[] = []
  if (target.category !== undefined) {
    const found = await named(container, "product_category", "name", target.category, across)
    if (!isNamed(found)) {
      return found
    }
    categoryId = found.id
    await scoped("category", found)
  }
  if (target.brand !== undefined) {
    const found = await brandNamed(container, target.brand, across)
    if (!isNamed(found)) {
      return found
    }
    brandId = found.id
    await scoped("brand", found)
  }
  if (target.collection !== undefined) {
    const found = await named(container, "product_collection", "title", target.collection, across)
    if (!isNamed(found)) {
      return found
    }
    const linked = await linkedIds(container, { collection_id: [found.id] })
    if (linked.count > linked.ids.size) {
      return tooMany(linked.count, cap)
    }
    narrow.push(linked.ids)
    await scoped("collection", found)
  }
  if (target.tag !== undefined) {
    const found = await named(container, "product_tag", "value", target.tag, across)
    if (!isNamed(found)) {
      return found
    }
    const linked = await linkedIds(container, { tags: { id: [found.id] } })
    if (linked.count > linked.ids.size) {
      return tooMany(linked.count, cap)
    }
    narrow.push(linked.ids)
    await scoped("tag", found)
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
