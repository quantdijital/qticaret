import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, getVariantAvailability } from "@medusajs/framework/utils"
import { MARKETPLACE_MODULE } from "../../../modules/marketplace"
import type MarketplaceModuleService from "../../../modules/marketplace/service"
import { DEMO_PRODUCTS } from "../data"
import { pickDemoCatalog } from "./catalog-pick"
import type { PickedVariant, VariantCandidate } from "./catalog-pick"

// Some demo products sell better: the best-seller list should have a shape
const POPULARITY: Record<string, number> = {
  "seramik-kupa": 3,
  "pamuklu-tisort": 2.6,
  "el-dokuma-havlu": 2.2,
  "yun-bere": 1.8,
  "keten-gomlek": 1.5,
  "bambu-kesme-tahtasi": 1.4,
  "cam-saklama-kabi-seti": 1.2,
  "keten-masa-ortusu": 1,
  "organik-tam-bugday-unu-1-kg": 0.9,
  "manuel-kahve-degirmeni": 0.7,
}

interface ProductRow {
  id: string
  handle: string
  status: string
  is_giftcard: boolean
  shipping_profile?: { id: string } | null
  sales_channels?: ({ id: string } | null)[] | null
  variants?:
    | ({
        id: string
        manage_inventory: boolean
        allow_backorder: boolean
        prices?: ({ currency_code: string } | null)[] | null
      } | null)[]
    | null
}

/**
 * The variants demo orders buy: what the store's sales channel can sell
 * now, priced in TRY and shipped by the demo option's profile (see
 * catalog-pick.ts for the choice).
 */
export async function demoCatalog(
  container: MedusaContainer,
  ctx: { salesChannelId: string; shippingProfileId: string },
  { ownCatalog = false }: { ownCatalog?: boolean } = {}
): Promise<{ source: "demo" | "shop"; variants: PickedVariant[] }> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "handle",
      "status",
      "is_giftcard",
      "shipping_profile.id",
      "sales_channels.id",
      "variants.id",
      "variants.manage_inventory",
      "variants.allow_backorder",
      "variants.prices.currency_code",
    ],
    filters: { status: "published" },
  })
  const products = data as unknown as ProductRow[]
  const ids = products.flatMap((product) =>
    (product.variants ?? []).flatMap((variant) => (variant ? [variant.id] : []))
  )
  const availability =
    ids.length > 0
      ? await getVariantAvailability(query, {
          variant_ids: ids,
          sales_channel_id: ctx.salesChannelId,
        })
      : {}
  const listed = ownCatalog ? await listedProducts(container, products) : new Set<string>()
  const candidates: VariantCandidate[] = products.flatMap((product) =>
    (product.variants ?? []).flatMap((variant) => {
      if (!variant) {
        return []
      }
      const unlimited = !variant.manage_inventory || variant.allow_backorder
      return [
        {
          handle: product.handle,
          variantId: variant.id,
          published: product.status === "published",
          inSalesChannel: (product.sales_channels ?? []).some(
            (channel) => channel?.id === ctx.salesChannelId
          ),
          hasPrice: (variant.prices ?? []).some((price) => price?.currency_code === "try"),
          shippable: product.shipping_profile?.id === ctx.shippingProfileId,
          giftCard: product.is_giftcard,
          available: unlimited ? null : (availability[variant.id]?.availability ?? 0),
          onMarketplace: listed.has(product.id),
        },
      ]
    })
  )
  return pickDemoCatalog(
    candidates,
    { handles: DEMO_PRODUCTS.map((product) => product.handle), popularity: POPULARITY },
    { ownCatalog }
  )
}

/** The products with a marketplace listing (any channel): their stock is the channel's too. */
async function listedProducts(
  container: MedusaContainer,
  products: ProductRow[]
): Promise<Set<string>> {
  if (products.length === 0) {
    return new Set()
  }
  const marketplace = container.resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
  const listings = await marketplace.listMarketplaceListings(
    { product_id: products.map((product) => product.id) },
    { select: ["product_id"] }
  )
  return new Set(listings.map((listing) => listing.product_id))
}
