import { z } from "@medusajs/framework/zod"
import { attributeMapSchema } from "../../../../lib/marketplaces/mapping"
import { REMOTE_ID_PATTERN, remoteIdSchema } from "../../../../lib/marketplaces/types"

/** `GET /admin/marketplaces/trendyol/categories`: a search in the cached tree. */
export const AdminGetTrendyolCategories = z
  .object({
    q: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
    leaf_only: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),
  })
  .strict()
export type AdminGetTrendyolCategoriesType = z.infer<typeof AdminGetTrendyolCategories>

/** `POST /admin/marketplaces/trendyol/mappings/:category_id`: the whole mapping, replaced. */
export const AdminPostTrendyolMapping = z
  .object({
    remote_category_id: remoteIdSchema,
    attribute_map: attributeMapSchema.default({}),
    brand_remote_id: remoteIdSchema.nullable().default(null),
  })
  .strict()
export type AdminPostTrendyolMappingType = z.infer<typeof AdminPostTrendyolMapping>

/** A marketplace category id in a path (text, types.ts); our category id is Medusa's (`pcat_…`). */
export const REMOTE_ID = REMOTE_ID_PATTERN
export const CATEGORY_ID = /^pcat_[0-9A-Za-z]{1,40}$/
