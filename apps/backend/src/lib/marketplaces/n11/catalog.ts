import { z } from "@medusajs/framework/zod"
import {
  ATTRIBUTES_MAX_BYTES,
  MAX_ATTRIBUTE_VALUES,
  MAX_CATEGORY_ATTRIBUTES,
  MAX_CATEGORY_NODES,
  countCategoryNodes,
  flattenCategoryTree,
} from "../trendyol/catalog"
import type { TrendyolCategoryNode } from "../trendyol/catalog"
import type { CategoryRow, RemoteAttribute, RemoteId } from "../types"
import type { N11Api } from "./client"
import type { N11Credentials } from "./credentials"

/**
 * N11's category tree and a category's attributes (developer.n11.com
 * documentation, n11-marketplace-entegrasyonu: kategori-agaci-listeleme,
 * kategori-ozellikleri-listeleme). The tree comes whole in one call, nodes
 * `{ id, parentId, name, subCategories }`, `subCategories: null` a leaf;
 * products go in leaves only. Its node shape is Trendyol's, so the
 * flattening is shared.
 *
 * The brand is no field of its own on N11: it is the attribute with id 1
 * ("Marka"), required, taking free text (`customValue`). It stays in the
 * attribute list as N11 gives it (capability `brands: "free_text"`).
 */

/** N11's brand attribute: "Marka", id 1 in every category. */
export const N11_BRAND_ATTRIBUTE_ID = "1"

type N11Node = TrendyolCategoryNode

const categoryNode: z.ZodType<N11Node> = z.lazy(() =>
  z.object({
    id: z.number().int().positive(),
    name: z.string().trim().min(1).max(300),
    parentId: z.number().int().nullish(),
    // `null` on a leaf
    subCategories: z
      .array(categoryNode)
      .max(MAX_CATEGORY_NODES)
      .nullish()
      .transform((children) => children ?? undefined),
  })
)

const nodes = z.array(categoryNode).max(MAX_CATEGORY_NODES)

// The documented answer is the tree; bare or under `categories` (to be confirmed, F16)
export const n11CategoryTreeSchema = z
  .union([nodes, z.object({ categories: nodes }).transform((body) => body.categories)])
  .superRefine((roots, context) => {
    if (countCategoryNodes(roots) > MAX_CATEGORY_NODES) {
      context.addIssue({ code: "custom", message: "too_many_categories" })
    }
  })

const valueSchema = z.object({
  id: z.number().int(),
  value: z.string().trim().max(300),
})

const attributeSchema = z.object({
  attributeId: z.number().int().positive(),
  attributeName: z.string().trim().max(300),
  isMandatory: z.boolean().default(false),
  isVariant: z.boolean().default(false),
  isSlicer: z.boolean().default(false),
  isCustomValue: z.boolean().default(false),
  attributeOrder: z.number().int().optional(),
  attributeValues: z.array(valueSchema).max(MAX_ATTRIBUTE_VALUES).nullish(),
})

export const n11CategoryAttributesSchema = z.object({
  categoryAttributes: z.array(attributeSchema).max(MAX_CATEGORY_ATTRIBUTES).nullish(),
})

export function n11AttributesOf(
  body: z.infer<typeof n11CategoryAttributesSchema>
): RemoteAttribute[] {
  const seen = new Set<number>()
  const entries = [...(body.categoryAttributes ?? [])].sort(
    (a, b) => (a.attributeOrder ?? 0) - (b.attributeOrder ?? 0)
  )
  return entries.flatMap((entry) => {
    if (seen.has(entry.attributeId)) {
      return []
    }
    seen.add(entry.attributeId)
    const brand = String(entry.attributeId) === N11_BRAND_ATTRIBUTE_ID
    return [
      {
        id: String(entry.attributeId),
        name: entry.attributeName,
        // The brand is required on N11 whatever a category's answer says
        required: entry.isMandatory || brand,
        allow_custom: entry.isCustomValue || brand,
        varianter: entry.isVariant,
        slicer: entry.isSlicer,
        values: (entry.attributeValues ?? []).map((value) => ({
          id: String(value.id),
          name: value.value,
        })),
      },
    ]
  })
}

/** The whole category tree, flat. */
export async function fetchN11CategoryTree(
  api: N11Api,
  credentials: N11Credentials,
  signal?: AbortSignal
): Promise<CategoryRow[]> {
  const roots = await api.request(credentials, "catalog", {
    method: "GET",
    path: ["cdn", "categories"],
    schema: n11CategoryTreeSchema,
    ...(signal ? { signal } : {}),
  })
  return flattenCategoryTree(roots)
}

/** A leaf category's attributes, its values with them (one call). */
export async function fetchN11CategoryAttributes(
  api: N11Api,
  credentials: N11Credentials,
  categoryId: RemoteId,
  signal?: AbortSignal
): Promise<RemoteAttribute[]> {
  const body = await api.request(credentials, "catalog", {
    method: "GET",
    path: ["cdn", "category", categoryId, "attribute"],
    schema: n11CategoryAttributesSchema,
    maxResponseBytes: ATTRIBUTES_MAX_BYTES,
    ...(signal ? { signal } : {}),
  })
  return n11AttributesOf(body)
}
