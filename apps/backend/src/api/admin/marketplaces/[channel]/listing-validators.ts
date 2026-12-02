import { z } from "@medusajs/framework/zod"
import { listingSettingsInputSchema } from "../../../../lib/marketplaces/listing-settings"
import { listingOverrideSchema } from "../../../../lib/marketplaces/stock-price"
import { remoteIdSchema } from "../../../../lib/marketplaces/types"
import { MAX_PUSH_PRODUCTS } from "../../../../workflows/async-job/types/marketplace-listings"

/** T-P3's listing routes (`/admin/marketplaces/:channel/...`). */

const productId = z.string().regex(/^prod_[0-9A-Za-z]{1,40}$/)
export const PRODUCT_ID = /^prod_[0-9A-Za-z]{1,40}$/
export const BRAND_ID = /^[0-9A-Za-z_]{1,60}$/

/** `GET .../products`: our products with their state on the channel. */
export const AdminGetMarketplaceProducts = z
  .object({
    q: z.string().trim().max(100).optional(),
    listed: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
export type AdminGetMarketplaceProductsType = z.infer<typeof AdminGetMarketplaceProducts>

/** `GET .../listings/states?product_ids=a,b`: the badges of a page of products. */
export const AdminGetListingStates = z
  .object({
    product_ids: z
      .string()
      .max(5000)
      .transform((value) => value.split(",").filter((id) => id !== ""))
      .pipe(z.array(productId).max(200)),
  })
  .strict()
export type AdminGetListingStatesType = z.infer<typeof AdminGetListingStates>

/** `POST .../listings`: these products sent (or matched); `force` sends unchanged content too. */
export const AdminPostListings = z
  .object({
    product_ids: z.array(productId).min(1).max(MAX_PUSH_PRODUCTS),
    force: z.boolean().default(false),
  })
  .strict()
export type AdminPostListingsType = z.infer<typeof AdminPostListings>

/** `POST .../products/:product_id/category`: the product's own remote category, or none. */
export const AdminPostCategoryOverride = z
  .object({ remote_category_id: remoteIdSchema.nullable() })
  .strict()
export type AdminPostCategoryOverrideType = z.infer<typeof AdminPostCategoryOverride>

/** `POST .../listing-settings`: the fields sent change, the rest stay (T-P4). */
export const AdminPostListingSettings = listingSettingsInputSchema
export type AdminPostListingSettingsType = z.infer<typeof AdminPostListingSettings>

/** `POST .../brands/:brand_id`: our brand as the channel knows it; both null removes it. */
export const AdminPostBrandMap = z
  .object({
    remote_id: remoteIdSchema.nullable(),
    remote_name: z.string().trim().min(1).max(200).nullable(),
  })
  .strict()
export type AdminPostBrandMapType = z.infer<typeof AdminPostBrandMap>

/** `GET .../remote-brands?q=`: the marketplace's brands by name. */
export const AdminGetRemoteBrands = z.object({ q: z.string().trim().min(2).max(100) }).strict()
export type AdminGetRemoteBrandsType = z.infer<typeof AdminGetRemoteBrands>

/** `POST .../issues/retry`: listing issues sent again. */
export const AdminPostIssueRetry = z
  .object({
    ids: z
      .array(z.string().regex(/^mpiss_[0-9A-Za-z]{1,40}$/))
      .min(1)
      .max(500),
  })
  .strict()
export type AdminPostIssueRetryType = z.infer<typeof AdminPostIssueRetry>

/** `POST .../listings/:variant_id/price-override`: the listing's own price rule, buffer or price; null removes it. */
export const AdminPostPriceOverride = z
  .object({ price_override: listingOverrideSchema.nullable() })
  .strict()
export type AdminPostPriceOverrideType = z.infer<typeof AdminPostPriceOverride>

export const VARIANT_ID = /^variant_[0-9A-Za-z]{1,40}$/
