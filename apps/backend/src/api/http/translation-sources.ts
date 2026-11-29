import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { CATALOG_EXTENSION_MODULE } from "../../modules/catalog-extension"
import type CatalogExtensionModuleService from "../../modules/catalog-extension/service"
import { categoryOf } from "../../workflows/catalog/category-description"

/**
 * The source row behind a route keyed by a Medusa record (adr/0089 Ek C4
 * part 2): a collection's or category's own row, null while the record has
 * none yet (the Turkish save makes it; a language write then answers
 * `translation.source_missing`). An unknown record is not found.
 */

const catalog = (container: MedusaContainer) =>
  container.resolve<CatalogExtensionModuleService>(CATALOG_EXTENSION_MODULE)

/** A collection's extension row id (its text's source). */
export async function collectionExtensionIdOf(
  container: MedusaContainer,
  collectionId: string
): Promise<string | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_collection",
    fields: ["id", "collection_extension.id"],
    filters: { id: collectionId },
  })
  const collection = data[0] as { collection_extension?: { id: string } | null } | undefined
  if (!collection) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "catalog.collection_unknown")
  }
  return collection.collection_extension?.id ?? null
}

async function assertCategory(container: MedusaContainer, categoryId: string): Promise<void> {
  if (!(await categoryOf(container, categoryId))) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "catalog.category_unknown")
  }
}

/** A category's text document row id. */
export async function categoryExtensionIdOf(
  container: MedusaContainer,
  categoryId: string
): Promise<string | null> {
  await assertCategory(container, categoryId)
  const [row] = await catalog(container).listCategoryExtensions(
    { category_id: categoryId },
    { select: ["id"], take: 1 }
  )
  return row?.id ?? null
}

/** A category picture's row id. */
export async function categoryImageIdOf(
  container: MedusaContainer,
  categoryId: string
): Promise<string | null> {
  await assertCategory(container, categoryId)
  const [row] = await catalog(container).listCategoryImages(
    { category_id: categoryId },
    { select: ["id"], take: 1 }
  )
  return row?.id ?? null
}

/** A product's booking settings row id (its program's source). */
export async function bookableIdOf(
  container: MedusaContainer,
  productId: string
): Promise<string | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id", "bookable.id"],
    filters: { id: productId },
  })
  const product = data[0] as { bookable?: { id: string } | null } | undefined
  if (!product) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "catalog.product_unknown")
  }
  return product.bookable?.id ?? null
}
