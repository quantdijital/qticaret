import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type { ContentDoc } from "../../../../lib/content"
import { legalLocaleOf } from "../../../../lib/legal"
import { CATALOG_LOCALE } from "../../../../lib/seo/locales"
import { LEGAL_MODULE } from "../../../../modules/legal"
import type LegalModuleService from "../../../../modules/legal/service"
import { renderLegal } from "../../../../workflows/legal/read"
import { servedTranslation } from "../../../../workflows/legal/translations"
import { kindOf } from "../../../admin/legal-documents/kind"
import { storefrontLocale } from "../../../http/store-locale"

/**
 * GET /store/legal/:kind (F13.1): the published text as the storefront
 * shows it, the shop's details filled in. A contract's order details
 * stay blank here; the checkout shows them filled for the cart (F13.2).
 *
 * `?locale=en` (docs/24 E1): the approved English text of the Turkish
 * version in force, with the Turkish title it translates (the storefront
 * links the Turkish text beside it); 404 when there is none, never the
 * Turkish text in its place. Without it, the Turkish answer as before.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const kind = kindOf(req)
  const locale = storefrontLocale(req)
  if (locale !== CATALOG_LOCALE) {
    const served = await servedTranslation(req.scope, kind, locale)
    if (!served) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "legal.not_published")
    }
    const { source, translation } = served
    res.json({
      document: {
        kind,
        version: translation.version,
        locale,
        title: translation.title,
        html: await renderLegal(
          req.scope,
          translation.body as unknown as ContentDoc,
          undefined,
          legalLocaleOf(locale)
        ),
        published_at: translation.published_at,
        source: { locale: CATALOG_LOCALE, title: source.title },
      },
    })
    return
  }
  const published = await req.scope
    .resolve<LegalModuleService>(LEGAL_MODULE)
    .versionOf(kind, "published")
  if (!published) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "legal.not_published")
  }
  res.json({
    document: {
      kind,
      version: published.version,
      title: published.title,
      html: await renderLegal(req.scope, published.body as unknown as ContentDoc),
      published_at: published.published_at,
    },
  })
}
