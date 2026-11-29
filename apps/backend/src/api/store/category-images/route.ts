import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { storeCategoryImages } from "../../../workflows/catalog/category-images"
import { varyOnPublishableKey } from "../../../lib/http/vary"
import { storefrontLocale } from "../../http/store-locale"
import { categoryImagesInLanguage } from "../catalog-language"

/**
 * GET /store/category-images (adr/0046 Ek 2026-11-04): the pictures of the
 * categories a shopper may see, for the storefront's category cards and
 * mega menu: the address, its alt text, and its size and versions where
 * the media library knows them. The same for everyone; kept a while.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  // adr/0089: another language's alt text, none where it has none
  const images = await categoryImagesInLanguage(
    req.scope,
    await storeCategoryImages(req.scope),
    storefrontLocale(req)
  )
  res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=3600")
  varyOnPublishableKey(res)
  res.json({ images })
}
