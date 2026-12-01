import { z } from "@medusajs/framework/zod"
import type { TrendyolApi } from "./client"
import type { TrendyolCredentials } from "./credentials"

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

const categoryNode: z.ZodType<TrendyolCategoryNode> = z.lazy(() =>
  z.object({
    id: z.number().int().positive(),
    name: z.string().trim().min(1).max(300),
    parentId: z.number().int().nullish(),
    subCategories: z.array(categoryNode).optional(),
  })
)

export const categoryTreeSchema = z.object({ categories: z.array(categoryNode) })

const valueSchema = z.object({ id: z.number().int(), name: z.string().trim().max(300) })

const categoryAttributeSchema = z.object({
  attribute: z.object({ id: z.number().int().positive(), name: z.string().trim().max(300) }),
  required: z.boolean().default(false),
  allowCustom: z.boolean().default(false),
  varianter: z.boolean().default(false),
  slicer: z.boolean().default(false),
  attributeValues: z.array(valueSchema).optional(),
})

export const categoryAttributesSchema = z.object({
  categoryAttributes: z.array(categoryAttributeSchema).default([]),
})

// The values call answers a list, bare or under a key, depending on the version
export const attributeValuesSchema = z.union([
  z.array(valueSchema),
  z.object({ attributeValues: z.array(valueSchema) }).transform((body) => body.attributeValues),
  z.object({ content: z.array(valueSchema) }).transform((body) => body.content),
])

/** A category as the cache keeps it: its full path for searching, whether products go in it. */
export interface CategoryRow {
  remote_id: number
  parent_remote_id: number | null
  name: string
  path: string
  leaf: boolean
}

export interface AttributeValue {
  id: number
  name: string
}

/** One attribute of a category, as the cache keeps it and the panel shows it. */
export interface CategoryAttribute {
  id: number
  name: string
  required: boolean
  allow_custom: boolean
  varianter: boolean
  slicer: boolean
  values: AttributeValue[]
}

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
        remote_id: node.id,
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
): CategoryAttribute[] {
  const seen = new Set<number>()
  return body.categoryAttributes.flatMap((entry) => {
    if (seen.has(entry.attribute.id)) {
      return []
    }
    seen.add(entry.attribute.id)
    return [
      {
        id: entry.attribute.id,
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
  categoryId: number,
  signal?: AbortSignal
): Promise<CategoryAttribute[]> {
  const extra = signal ? { signal } : {}
  const body = await api.request(credentials, "catalog", {
    method: "GET",
    path: ["product", "categories", String(categoryId), "attributes"],
    schema: categoryAttributesSchema,
    ...extra,
  })
  const attributes = categoryAttributesOf(body)
  for (const attribute of attributes) {
    if (attribute.required && !attribute.allow_custom && attribute.values.length === 0) {
      attribute.values = await api.request(credentials, "catalog", {
        method: "GET",
        path: [
          "product",
          "categories",
          String(categoryId),
          "attributes",
          String(attribute.id),
          "values",
        ],
        schema: attributeValuesSchema,
        ...extra,
      })
    }
  }
  return attributes
}
