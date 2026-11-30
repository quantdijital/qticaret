import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MessageLocale } from "../../../lib/errors/messages"
import { emailLinkUrl } from "../../../lib/messaging/links"
import { DEFAULT_MESSAGE_LOCALE, isMessageLocale } from "../../../lib/messaging/locale"
import type { StockAlertVars } from "../../../lib/messaging/templates"
import { storefrontPathIn } from "../../../lib/seo/locales"
import { BACK_IN_STOCK_MODULE } from "../../../modules/back-in-stock"
import type BackInStockModuleService from "../../../modules/back-in-stock/service"
import { URL_REGISTRY_MODULE } from "../../../modules/url-registry"
import type UrlRegistryModuleService from "../../../modules/url-registry/service"
import { CATALOG_ENTITY_TYPES } from "../../catalog/entity-paths"
import { brandOf } from "../brand"
import type { Loaded } from "./types"
import { localeField } from "./types"

type Container = Pick<MedusaContainer, "resolve">

interface VariantRow {
  title: string | null
  product?: { id: string; title: string; variants?: ({ id: string } | null)[] | null } | null
}

/** The product's storefront path in `locale`, else its Turkish one (an English ask came from a page). */
export async function productPathOf(
  container: Container,
  productId: string,
  locale: MessageLocale
): Promise<string | null> {
  const registry = container.resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
  const pathIn = async (language: string) => {
    const [entry] = await registry.listUrlEntries(
      {
        locale: language,
        entity_type: CATALOG_ENTITY_TYPES.product,
        entity_id: productId,
        status: "active",
      },
      { take: 1, select: ["path"] }
    )
    return entry ? storefrontPathIn(language, entry.path) : null
  }
  const localized = locale === DEFAULT_MESSAGE_LOCALE ? null : await pathIn(locale)
  return localized ?? (await pathIn(DEFAULT_MESSAGE_LOCALE))
}

/**
 * A stock alert's e-mail (F10.5): its product, the product's storefront
 * page, and for a guest's confirmation the link with the token only the
 * request knew, in the language it was asked in (docs/24 E3). The address
 * is decrypted here, to send.
 */
export async function loadStockAlert(
  container: Container,
  alertId: string,
  extra: Readonly<Record<string, string>>
): Promise<Loaded<StockAlertVars> | null> {
  const alerts = container.resolve<BackInStockModuleService>(BACK_IN_STOCK_MODULE)
  const [alert] = await alerts.listStockAlerts({ id: alertId }, { take: 1 })
  const email = alert ? await alerts.addressOf(alert.id) : null
  if (!alert || !email) {
    return null
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: ["title", "product.id", "product.title", "product.variants.id"],
    filters: { id: alert.variant_id },
  })
  const variant = data[0] as VariantRow | undefined
  if (!variant?.product) {
    return null
  }
  const locale = isMessageLocale(alert.locale) ? alert.locale : DEFAULT_MESSAGE_LOCALE
  const path = await productPathOf(container, variant.product.id, locale)
  const { storefrontUrl } = await brandOf(container)
  const token = extra["token"]
  return {
    vars: {
      product: variant.product.title,
      variant: (variant.product.variants?.length ?? 0) > 1 ? variant.title : null,
      productUrl: storefrontUrl && path ? `${storefrontUrl}${path}` : null,
      // The storefront's page once the shop has a host (adr/0038 Ek 2026-11-02)
      confirmUrl: token
        ? emailLinkUrl("stock_alert", token, storefrontUrl, undefined, locale)
        : null,
    },
    recipients: { email },
    receiverId: alert.customer_id,
    resourceType: "stock_alert",
    ...localeField(locale),
  }
}
