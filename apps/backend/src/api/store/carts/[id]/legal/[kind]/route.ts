import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { ValidationError } from "../../../../../../lib/errors"
import { ORDER_KINDS, legalLocaleOf } from "../../../../../../lib/legal"
import { CATALOG_LOCALE } from "../../../../../../lib/seo/locales"
import { LEGAL_MODULE } from "../../../../../../modules/legal"
import type LegalModuleService from "../../../../../../modules/legal/service"
import { cartContract, renderContract } from "../../../../../../workflows/legal/contracts"
import { servedTranslation } from "../../../../../../workflows/legal/translations"
import { kindOf } from "../../../../../admin/legal-documents/kind"
import { storefrontLocale } from "../../../../../http/store-locale"
import type { StoreGetCartContractType } from "../../legal-consents/validators"

/**
 * GET /store/carts/:id/legal/:kind (F13.2): a contract made with an order,
 * filled with the cart as the shopper is about to buy it, for the checkout
 * to show before it is accepted. The version and `body_hash` (the hash of
 * the text served) come back to be sent with the consent; a text in
 * another language replaced since is refused (409 `legal.version_changed`).
 *
 * `?locale=en` (docs/24 E1): the approved English text of the Turkish
 * version in force when there is one, else the Turkish text (a cart in
 * another currency gets 400 `international.english_legal_missing`
 * instead, as its payment does); `locale`
 * says which it is, to be sent back with the consent, and `source` names
 * the Turkish text an English one translates. Without it, as before.
 */
export async function GET(
  req: MedusaStoreRequest<unknown, StoreGetCartContractType>,
  res: MedusaResponse
): Promise<void> {
  const kind = kindOf(req)
  if (!ORDER_KINDS.has(kind)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "legal.unknown")
  }
  const locale = storefrontLocale(req)
  const cart = await cartContract(
    req.scope,
    req.params["id"] ?? "",
    req.validatedQuery.payment ?? null
  )
  if (
    !cart ||
    cart.completed ||
    !req.publishable_key_context.sales_channel_ids.includes(cart.sales_channel_id ?? "")
  ) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "carts.unknown")
  }
  res.setHeader("Cache-Control", "no-store")
  const served = locale === CATALOG_LOCALE ? null : await servedTranslation(req.scope, kind, locale)
  if (served) {
    res.json({
      document: {
        kind,
        version: served.translation.version,
        body_hash: served.translation.body_hash,
        locale,
        title: served.translation.title,
        html: await renderContract(
          req.scope,
          served.translation.body,
          cart.facts,
          legalLocaleOf(locale)
        ),
        source: { locale: CATALOG_LOCALE, title: served.source.title },
      },
    })
    return
  }
  // A cart in another currency is sold in English only (security review of PR #550, M1)
  if (locale !== CATALOG_LOCALE && cart.currency !== "try") {
    throw new ValidationError("international.english_legal_missing")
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
      body_hash: published.body_hash,
      ...(locale === CATALOG_LOCALE ? {} : { locale: CATALOG_LOCALE }),
      title: published.title,
      html: await renderContract(req.scope, published.body, cart.facts),
    },
  })
}
