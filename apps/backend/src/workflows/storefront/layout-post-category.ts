import type { MedusaContainer } from "@medusajs/framework/types"
import { CONTENT_MODULE } from "../../modules/content"
import type ContentModuleService from "../../modules/content/service"

/**
 * The handle of the blog category a posts section names (satış sitesi
 * planı e), as `GET /store/content?category=` takes it; null when it names
 * none or the category is gone (the section then shows every post, as one
 * saved before it). Only a source row, a category's (never a tag's).
 */
export async function postCategoryHandle(
  container: MedusaContainer,
  section: { post_category_id?: string | null | undefined }
): Promise<string | null> {
  const id = section.post_category_id
  if (!id) {
    return null
  }
  const [term] = await container
    .resolve<ContentModuleService>(CONTENT_MODULE)
    .listContentTerms({ id, kind: "category", source_id: null }, { select: ["handle"], take: 1 })
  return term?.handle ?? null
}
