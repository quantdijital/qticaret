import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { ConflictError } from "../../lib/errors"
import { WITHIN_LIMIT, exportLimitOf } from "../../lib/international/export-limit"
import type { ExportLimitCheck, ExportLimitLine } from "../../lib/international/export-limit"
import type { MedusaAmount } from "../../lib/money"
import { EXCHANGE_RATES_MODULE } from "../../modules/exchange-rates"
import type ExchangeRatesModuleService from "../../modules/exchange-rates/service"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type { InternationalSettings } from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"

type Container = Pick<MedusaContainer, "resolve">

interface CartRow {
  id: string
  currency_code?: string | null
  completed_at?: unknown
  sales_channel_id?: string | null
  item_total?: MedusaAmount | null
  items?:
    | ({
        quantity?: unknown
        variant?: { weight?: number | null; product?: { weight?: number | null } | null } | null
      } | null)[]
    | null
}

async function cartOf(container: Container, cartId: string): Promise<CartRow | undefined> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: [
      "id",
      "currency_code",
      "completed_at",
      "sales_channel_id",
      // The goods' value: the lines, KDV in as the region shows them; no shipping (lira only)
      "item_total",
      "items.quantity",
      "items.variant.weight",
      "items.variant.product.weight",
    ],
    filters: { id: cartId },
  })
  return (data as CartRow[])[0]
}

/** A variant without its own weight takes the product's (adr/0054). */
const linesOf = (cart: CartRow): ExportLimitLine[] =>
  (cart.items ?? []).flatMap((item) =>
    item
      ? [
          {
            quantity: Number(item.quantity ?? 0),
            weight: item.variant?.weight ?? item.variant?.product?.weight ?? null,
          },
        ]
      : []
  )

/**
 * Whether this storefront's open cart passes micro-export's limits
 * (docs/24 D2-5): 30.000 € and 600 kg a shipment. Weighed only for a
 * foreign-currency cart while the shop's "ETGB sınırı uyarısı" is on;
 * the value in euros through the TCMB's last stored buying rates (none
 * stored: the value is not weighed), the weight from the variants' (else
 * the products') weights. Reads only; nothing comes from the request but
 * the cart id. Another channel's cart reads as missing; a completed one
 * is 409.
 */
export async function cartExportLimit(
  container: Container,
  cartId: string,
  salesChannelIds: readonly string[]
): Promise<ExportLimitCheck> {
  const cart = await cartOf(container, cartId)
  if (!cart || !salesChannelIds.includes(cart.sales_channel_id ?? "")) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "cart.unknown")
  }
  if (cart.completed_at) {
    throw new ConflictError("cart.completed")
  }
  const currency = (cart.currency_code ?? "try").toLowerCase()
  if (currency === "try") {
    return WITHIN_LIMIT
  }
  const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  const international = (await settings.getSection(
    "international"
  )) as unknown as InternationalSettings
  if (!international.etgb_limit_warning) {
    return WITHIN_LIMIT
  }
  const rates = container.resolve<ExchangeRatesModuleService>(EXCHANGE_RATES_MODULE)
  const [store, own, euro] = await Promise.all([
    settings.getSection("store") as Promise<unknown> as Promise<{ weight_unit?: "g" | "kg" }>,
    currency === "eur" ? Promise.resolve(null) : rates.lastRate(currency),
    currency === "eur" ? Promise.resolve(null) : rates.lastRate("eur"),
  ])
  return exportLimitOf({
    currency,
    value: cart.item_total ?? 0,
    // Customs values a declaration at the TCMB's buying rate
    currencyRate: own?.forex_buying ?? null,
    euroRate: euro?.forex_buying ?? null,
    lines: linesOf(cart),
    weightUnit: store.weight_unit === "kg" ? "kg" : "g",
  })
}
