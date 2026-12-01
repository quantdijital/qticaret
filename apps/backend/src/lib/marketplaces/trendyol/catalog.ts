import { z } from "@medusajs/framework/zod"
import type { TrendyolApi } from "./client"
import type { TrendyolCredentials } from "./credentials"
import type { CategoryRow, RemoteAttribute, RemoteId, RemoteValue } from "../types"

export type { CategoryRow }

/**
 * Trendyol's category tree and a category's attributes (docs/entegrasyonlar/
 * pazaryeri.md §3, P2): read with the shop's account, kept in the
 * `marketplace` module's cache. Trendyol suggests reading them weekly. The
 * answers are parsed leniently (unknown fields dropped) and turned into flat
 * rows here; nothing in them is personal data.
 */

export interface TrendyolCategoryNode {
  id: number
  name: string
  parentId?: number | null | undefined
  subCategories?: TrendyolCategoryNode[] | undefined
}

/**
 * What an answer may hold at most (security review O2): Trendyol's tree
 * has some thousands of categories, a leaf tens of attributes, an
 * attribute some hundreds of values. Beyond these the answer is refused
 * (`invalid_response`), not cut: a cut list would be cached as whole.
 */
export const MAX_CATEGORY_NODES = 50_000
export const MAX_CATEGORY_ATTRIBUTES = 300
export const MAX_ATTRIBUTE_VALUES = 5_000
/** A leaf's attributes and an attribute's values are far smaller than the tree (5 MB, the client's). */
export const ATTRIBUTES_MAX_BYTES = 2 * 1024 * 1024
export const VALUES_MAX_BYTES = 1024 * 1024

const categoryNode: z.ZodType<TrendyolCategoryNode> = z.lazy(() =>
  z.object({
    id: z.number().int().positive(),
    name: z.string().trim().min(1).max(300),
    parentId: z.number().int().nullish(),
    subCategories: z.array(categoryNode).max(MAX_CATEGORY_NODES).optional(),
  })
)

/** Every node of the tree, counted without recursion. */
export function countCategoryNodes(roots: readonly TrendyolCategoryNode[]): number {
  let count = 0
  const stack: (readonly TrendyolCategoryNode[])[] = [roots]
  for (let nodes = stack.pop(); nodes; nodes = stack.pop()) {
    count += nodes.length
    for (const node of nodes) {
      if (node.subCategories && node.subCategories.length > 0) {
        stack.push(node.subCategories)
      }
    }
  }
  return count
}

export const categoryTreeSchema = z
  .object({ categories: z.array(categoryNode).max(MAX_CATEGORY_NODES) })
  .superRefine((body, context) => {
    if (countCategoryNodes(body.categories) > MAX_CATEGORY_NODES) {
      context.addIssue({ code: "custom", message: "too_many_categories" })
    }
  })

// Trendyol's ids are numbers; the cache keeps every channel's as text (types.ts)
const valueSchema = z
  .object({ id: z.number().int(), name: z.string().trim().max(300) })
  .transform((value): RemoteValue => ({ id: String(value.id), name: value.name }))
const valuesSchema = z.array(valueSchema).max(MAX_ATTRIBUTE_VALUES)

const categoryAttributeSchema = z.object({
  attribute: z.object({ id: z.number().int().positive(), name: z.string().trim().max(300) }),
  required: z.boolean().default(false),
  allowCustom: z.boolean().default(false),
  varianter: z.boolean().default(false),
  slicer: z.boolean().default(false),
  attributeValues: valuesSchema.optional(),
})

export const categoryAttributesSchema = z.object({
  categoryAttributes: z.array(categoryAttributeSchema).max(MAX_CATEGORY_ATTRIBUTES).default([]),
})

// The values call answers a list, bare or under a key, depending on the version
export const attributeValuesSchema = z.union([
  valuesSchema,
  z.object({ attributeValues: valuesSchema }).transform((body) => body.attributeValues),
  z.object({ content: valuesSchema }).transform((body) => body.content),
])

/** Depth of the tree followed at most: Trendyol's is about six; deeper is refused, not looped. */
const MAX_DEPTH = 12
export const PATH_SEPARATOR = " > "

/** The tree as flat rows, parents before children; a repeated id keeps its first place. */
export function flattenCategoryTree(roots: readonly TrendyolCategoryNode[]): CategoryRow[] {
  const rows: CategoryRow[] = []
  const seen = new Set<number>()
  const walk = (
    nodes: readonly TrendyolCategoryNode[],
    parent: CategoryRow | null,
    depth: number
  ) => {
    if (depth > MAX_DEPTH) {
      return
    }
    for (const node of nodes) {
      if (seen.has(node.id)) {
        continue
      }
      seen.add(node.id)
      const children = node.subCategories ?? []
      const row: CategoryRow = {
        remote_id: String(node.id),
        parent_remote_id: parent?.remote_id ?? null,
        name: node.name,
        path: parent ? `${parent.path}${PATH_SEPARATOR}${node.name}` : node.name,
        leaf: children.length === 0,
      }
      rows.push(row)
      walk(children, row, depth + 1)
    }
  }
  walk(roots, null, 0)
  return rows
}

export function categoryAttributesOf(
  body: z.infer<typeof categoryAttributesSchema>
): RemoteAttribute[] {
  const seen = new Set<number>()
  return body.categoryAttributes.flatMap((entry) => {
    if (seen.has(entry.attribute.id)) {
      return []
    }
    seen.add(entry.attribute.id)
    return [
      {
        id: String(entry.attribute.id),
        name: entry.attribute.name,
        required: entry.required,
        allow_custom: entry.allowCustom,
        varianter: entry.varianter,
        slicer: entry.slicer,
        values: entry.attributeValues ?? [],
      },
    ]
  })
}

/** The whole category tree, flat. */
export async function fetchCategoryTree(
  api: TrendyolApi,
  credentials: TrendyolCredentials,
  signal?: AbortSignal
): Promise<CategoryRow[]> {
  const body = await api.request(credentials, "catalog", {
    method: "GET",
    path: ["product", "product-categories"],
    schema: categoryTreeSchema,
    ...(signal ? { signal } : {}),
  })
  return flattenCategoryTree(body.categories)
}

/**
 * A leaf category's attributes. A required attribute that came without
 * its values and takes no free text has them read on their own (only the
 * required ones: the catalogue group's budget is small).
 */
export async function fetchCategoryAttributes(
  api: TrendyolApi,
  credentials: TrendyolCredentials,
  categoryId: RemoteId,
  signal?: AbortSignal
): Promise<RemoteAttribute[]> {
  const extra = signal ? { signal } : {}
  const body = await api.request(credentials, "catalog", {
    method: "GET",
    path: ["product", "categories", categoryId, "attributes"],
    schema: categoryAttributesSchema,
    maxResponseBytes: ATTRIBUTES_MAX_BYTES,
    ...extra,
  })
  const attributes = categoryAttributesOf(body)
  for (const attribute of attributes) {
    if (attribute.required && !attribute.allow_custom && attribute.values.length === 0) {
      attribute.values = await api.request(credentials, "catalog", {
        method: "GET",
        path: ["product", "categories", categoryId, "attributes", attribute.id, "values"],
        schema: attributeValuesSchema,
        maxResponseBytes: VALUES_MAX_BYTES,
        ...extra,
      })
    }
  }
  return attributes
}
