import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { summaryDocOf } from "../../../../../lib/catalog/summary"
import { contentDoc, docStats, renderDoc } from "../../../../../lib/content"
import { bodyImagesOf } from "../../../content/covers"
import type { BodyImage } from "../../../content/covers"
import { CATALOG_LOCALE } from "../../../../../lib/seo/locales"
import { inLanguage, servedTranslations } from "../../../../../workflows/translations/store-reads"
import type { Row } from "../../../../../workflows/translations/target"

interface ProductTexts {
  html: string | null
  summary_html: string | null
  images: BodyImage[]
}

/** Whether a language answer has the record's texts (adr/0089 §6). */
export interface TranslationMark {
  locale: string
  complete: boolean
}

const NO_TEXTS: ProductTexts = { html: null, summary_html: null, images: [] }

interface ProductRow {
  status?: string | null
  sales_channels?: ({ id: string } | null)[] | null
  product_extension?: { id?: string; description_doc?: unknown; summary_doc?: unknown } | null
}

/**
 * GET /store/products/:id/description (adr/0055): a published product's
 * description document of this storefront as the server renders a page's
 * (adr/0019), for the product page; null when the product has plain text
 * only (the page shows `description`). Its short description (adr/0055 Ek
 * 2026-11-06) as `summary_html`, the same way; null without one. A stored
 * document is checked again before it is rendered: one that no longer
 * reads as a document is none. Another product reads as unknown.
 */
export async function storeProductDescription(
  container: Pick<MedusaContainer, "resolve">,
  productId: string,
  salesChannelIds: readonly string[],
  // adr/0089: another language answers its approved, complete texts, else says so
  locale: string = CATALOG_LOCALE
): Promise<ProductTexts | (ProductTexts & { translation: TranslationMark })> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: [
      "id",
      "status",
      "sales_channels.id",
      "product_extension.id",
      "product_extension.description_doc",
      "product_extension.summary_doc",
    ],
    filters: { id: productId },
  })
  const product = data[0] as ProductRow | undefined
  const listed = (product?.sales_channels ?? []).some((channel) =>
    salesChannelIds.includes(channel?.id ?? "")
  )
  if (product?.status !== "published" || !listed) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "catalog.product_unknown")
  }
  if (locale === CATALOG_LOCALE) {
    return productTexts(container, product.product_extension)
  }
  const extension = product.product_extension
  const served = extension?.id
    ? (
        await servedTranslations(
          container,
          "product_extension",
          [extension as unknown as Row],
          locale
        )
      ).get(extension.id)
    : undefined
  // Not served: no text at all, and the answer says why (K10, K22); the source's never stands in
  if (!served) {
    return { ...NO_TEXTS, translation: { locale, complete: false } }
  }
  return {
    ...(await productTexts(container, inLanguage("product_extension", extension ?? {}, served))),
    translation: { locale, complete: true },
  }
}

/**
 * A product's long and short descriptions as HTML (adr/0055), whatever its
 * state: the published page's answer above, and a draft's signed preview.
 */
export async function productTexts(
  container: Pick<MedusaContainer, "resolve">,
  extension: ProductRow["product_extension"]
): Promise<{ html: string | null; summary_html: string | null; images: BodyImage[] }> {
  const stored = extension?.description_doc
  const doc = stored === null || stored === undefined ? null : contentDoc.safeParse(stored)
  const html = doc?.success ? renderDoc(doc.data) : ""
  const summary = summaryDocOf(extension?.summary_doc)
  const summaryHtml = summary ? renderDoc(summary) : ""
  const srcs = [doc?.success ? doc.data : null, summary].flatMap((each) =>
    each ? docStats(each).images.map((image) => image.src) : []
  )
  return {
    html: html === "" ? null : html,
    summary_html: summaryHtml === "" ? null : summaryHtml,
    images: await bodyImagesOf(container, srcs),
  }
}
