import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../../lib/logging"
import { CATALOG_LOCALE, storefrontLocaleOf } from "../../lib/seo/locales"
import { BRANDS_MODULE } from "../../modules/brands"
import type BrandsModuleService from "../../modules/brands/service"
import { inLanguage, servedTranslations } from "../../workflows/translations/store-reads"
import type { Row } from "../../workflows/translations/target"

/**
 * The Store product routes in another language (adr/0089 Ek C4 part 2):
 * what our modules add to Medusa's answer (`brand`, `product_extension`'s
 * texts) is the language's or not there, never Turkish (K22). A brand
 * without an approved, complete row there is left out (its page does not
 * exist in the language); a product's own texts are its served row's,
 * null without one. Medusa's own fields are its translation module's.
 */

type Product = Record<string, unknown> & { id?: unknown }

const isRow = (value: unknown): value is Product =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const TEXTS = ["description_doc", "summary_doc", "badge"] as const

function productsOf(body: unknown): Product[] {
  if (!isRow(body)) {
    return []
  }
  const listed = Array.isArray(body["products"]) ? (body["products"] as unknown[]) : []
  return [body["product"], ...listed].filter(isRow)
}

async function brandsIn(container: MedusaContainer, products: Product[], locale: string) {
  const ids = products.flatMap((product) => {
    const brand = product["brand"]
    return isRow(brand) && typeof brand.id === "string" ? [brand.id] : []
  })
  if (ids.length === 0) {
    return
  }
  // Measured against the whole source (its description too), as the brand's page is
  const sources = (await container
    .resolve<BrandsModuleService>(BRANDS_MODULE)
    .listBrands({ id: [...new Set(ids)] }, { take: null })) as unknown as Row[]
  const served = await servedTranslations(container, "brand", sources, locale)
  for (const product of products) {
    const brand = product["brand"]
    if (isRow(brand)) {
      const row = served.get(brand.id as string)
      product["brand"] = row ? { ...brand, name: row["name"] ?? null } : null
    }
  }
}

async function extensionsIn(container: MedusaContainer, products: Product[], locale: string) {
  const asked = products.filter((product) => isRow(product["product_extension"]))
  if (
    !asked.some((product) =>
      TEXTS.some((field) => field in (product["product_extension"] as Product))
    )
  ) {
    return
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id", "product_extension.id", ...TEXTS.map((field) => `product_extension.${field}`)],
    filters: { id: asked.map((product) => product.id as string) },
  })
  const sources = new Map(
    (data as { id: string; product_extension?: Row | null }[]).flatMap((product) =>
      product.product_extension ? [[product.id, product.product_extension] as const] : []
    )
  )
  const served = await servedTranslations(
    container,
    "product_extension",
    [...sources.values()],
    locale
  )
  for (const product of asked) {
    const own = product["product_extension"] as Product
    const source = sources.get(product.id as string)
    const row = source ? served.get(source.id) : undefined
    const texts = inLanguage("product_extension", {}, row ?? { id: "" })
    for (const field of TEXTS) {
      if (field in own) {
        own[field] = (texts as Record<string, unknown>)[field] ?? null
      }
    }
  }
}

/** Drops every value of ours a failed lookup could have left in Turkish. */
function withoutOurTexts(products: Product[]): void {
  for (const product of products) {
    if ("brand" in product) {
      product["brand"] = null
    }
    const own = product["product_extension"]
    if (isRow(own)) {
      for (const field of TEXTS) {
        if (field in own) {
          own[field] = null
        }
      }
    }
  }
}

/**
 * On `/store/products` and a product's page: under `?locale=` other than
 * the default, the answer's brand and own texts are put in the language
 * before it is sent. A lookup that fails sends the answer without them.
 */
export function storeProductLanguage(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
): void {
  const locale = storefrontLocaleOf((req as { locale?: unknown }).locale)
  if (!["GET", "HEAD"].includes(req.method) || !locale || locale === CATALOG_LOCALE) {
    next()
    return
  }
  const send = res.json.bind(res)
  res.json = (body: unknown) => {
    const products = productsOf(body)
    if (products.length === 0) {
      return send(body)
    }
    Promise.all([
      brandsIn(req.scope, products, locale),
      extensionsIn(req.scope, products, locale),
    ]).then(
      () => send(body),
      (error: unknown) => {
        logger.warn({ event: "store_products.language_failed", err: errorSummary(error) })
        withoutOurTexts(products)
        send(body)
      }
    )
    return res
  }
  next()
}
