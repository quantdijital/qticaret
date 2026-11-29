import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { StoredAddon } from "../../lib/catalog/addons"
import { productAddonsAmong } from "../addons/effective"

/**
 * The add-ons of the product a source extension row belongs to (its own
 * and its templates', adr/0052 Ek 2026-11-23), as the product page shows
 * them: what a language write's add-on texts are held to.
 */
export async function productAddonsOfExtension(
  container: Pick<MedusaContainer, "resolve">,
  extensionId: string
): Promise<StoredAddon[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_extension",
    fields: ["id", "product.id"],
    filters: { id: extensionId },
  })
  const productId = (data[0] as { product?: { id: string } | null } | undefined)?.product?.id
  if (!productId) {
    return []
  }
  return (await productAddonsAmong(container, [productId])).get(productId) ?? []
}
