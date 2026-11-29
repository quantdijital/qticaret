import { container } from "@medusajs/framework"
import { randomBytes } from "node:crypto"
import { ValidationError } from "../errors"
import { INTEGRATION_CREDENTIALS_MODULE } from "../../modules/integration-credentials"
import type { CredentialProviderName } from "../../modules/integration-credentials/providers"
import type IntegrationCredentialsModuleService from "../../modules/integration-credentials/service"
import type { AccountDetails } from "../integrations/account-check"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import type {
  LegalSettings,
  ShippingSettings,
  StoreSettings,
} from "../../modules/platform-settings/sections"
import type { LabelSender } from "./label"
import { localPhone } from "./receiver"
import { defaultParcelOf, parcelLinesOf, parcelOf } from "./parcel"
import type { OrderItemRow, ParcelLine, ParcelUnits } from "./parcel"
import { kurus, toMedusaAmount } from "../money"
import type { Kurus } from "../money"
import { tablePrice } from "./rates"
import { quoteContextOf, shippingQuote } from "./quote"
import type { QuoteLine } from "./quote"

/**
 * What a carrier provider reads of the shop at the time of the call, from
 * the app's shared container (adr/0027, adr/0031, adr/0035; the narrow
 * exception in apps/backend/CLAUDE.md): its account, its units, its
 * price table by desi and its default parcel (adr/0054).
 */

/** The shop's account with a carrier; refused when none is stored. */
export async function storedCarrierAccount<T>(
  provider: CredentialProviderName,
  read: (account: AccountDetails | null) => T | null
): Promise<T> {
  const credentials = container.resolve<IntegrationCredentialsModuleService>(
    INTEGRATION_CREDENTIALS_MODULE
  )
  const account = read(await credentials.read(provider))
  if (!account) {
    throw new ValidationError("shipping.carrier_not_connected")
  }
  return account
}

const settings = () => container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)

/** The units the shop keeps product weights and measures in (Settings > Store), read per call. */
export async function storeUnits(): Promise<ParcelUnits> {
  const store = (await settings().getSection("store")) as unknown as StoreSettings
  return { weight_unit: store.weight_unit, dimension_unit: store.dimension_unit }
}

/**
 * The sender a carrier label prints when the carrier wants it (DHL
 * eCommerce): the shop's legal name and address and its phone, all of
 * them already public (the storefront's footer, adr/0048). Null without a
 * name: the label goes without a sender, the carrier knows it from the
 * contract.
 */
export async function shopSender(): Promise<LabelSender | null> {
  const [legal, store] = (await Promise.all([
    settings().getSection("legal"),
    settings().getSection("store"),
  ])) as unknown as [LegalSettings, StoreSettings]
  const name = legal.company_title?.trim()
  if (!name) {
    return null
  }
  return {
    name,
    address: legal.address?.trim() ? legal.address.trim() : null,
    phone: localPhone(store.contact_phone) || null,
  }
}

/**
 * The shop's own contact e-mail (Settings > Store), for a carrier that
 * refuses a receiver without one when the order has none (DHL eCommerce:
 * an order staff made by hand). Null when the shop set none.
 */
export async function shopContactEmail(): Promise<string | null> {
  const store = (await settings().getSection("store")) as unknown as StoreSettings
  return store.contact_email
}

/** The shop's price table by desi (Settings > Shipping, F7.8), read per call. */
export const shippingRates = async (): Promise<ShippingSettings> =>
  (await settings().getSection("shipping")) as unknown as ShippingSettings

/**
 * The parcel the lines make; a line without measures (or with one that
 * cannot be a measure) takes the shop's default parcel (adr/0054). Never
 * refused: the carrier measures the real parcel.
 */
export async function parcelFor(lines: ParcelLine[]) {
  const [units, shipping] = await Promise.all([storeUnits(), shippingRates()])
  return parcelOf(lines, units, defaultParcelOf(shipping.default_parcel, units))
}

/** The parcel a fulfillment packs: the order's lines at the quantities packed. */
export function packedParcelOf(
  packedItems: readonly { line_item_id?: string | null; quantity?: number | null }[],
  orderItems: readonly OrderItemRow[] | null | undefined
) {
  const packed = new Map(packedItems.map((item) => [item.line_item_id, item.quantity ?? 0]))
  return parcelFor(
    parcelLinesOf((orderItems ?? []).map((row) => ({ ...row, quantity: packed.get(row.id) ?? 0 })))
  )
}

/** The parcel priced by the shop's table, tax included; refused past its last band without a rate. */
export async function tablePriceOf(desi: number): Promise<Kurus> {
  const rates = await shippingRates()
  const price = tablePrice(rates.rate_table, rates.over_desi_price, desi)
  if (price === null) {
    throw new ValidationError("shipping.no_rate")
  }
  return price
}

/** A quote in kuruş as Medusa takes a calculated price: lira, KDV in. */
export const calculatedPriceOf = (amount: Kurus) => ({
  calculated_amount: Number(toMedusaAmount(amount)),
  is_calculated_price_tax_inclusive: true,
})

/** A cart line as the quote and the parcel read it. */
export type CartLine = OrderItemRow & QuoteLine

/** A provider context's lines, the missing ones left out. */
export const cartLinesOf = (context: { items?: readonly (CartLine | null)[] | null }): CartLine[] =>
  (context.items ?? []).filter((item): item is CartLine => item !== null)

/** The lines' parcel by the shop's desi table: the base the table quote and the cart's estimate share. */
export async function tableBaseOf(lines: readonly OrderItemRow[]): Promise<Kurus> {
  return tablePriceOf((await parcelFor(parcelLinesOf(lines))).desi)
}

/** A provider context: the cart's lines and its currency (Medusa passes the whole cart). */
export interface QuotedCart {
  items?: readonly (CartLine | null)[] | null
  currency_code?: string | null
}

/**
 * Shipping prices are lira (docs/24 §3 D1-3): the flat amount, the desi
 * table, the free-shipping threshold and the surcharges are kuruş the
 * panel entered in TL. A cart in another currency is refused rather than
 * charged lira kuruş as its own currency's cents. A context without a
 * currency (our own quotes) is lira.
 */
export function assertLiraShipping(context: { currency_code?: string | null }): void {
  const currency = context.currency_code?.toLowerCase()
  if (currency && currency !== "try") {
    throw new ValidationError("shipping.lira_only", { field: "currency_code" })
  }
}

/**
 * A cart's price by the shop's desi table (adr/0035), through the one
 * shipping quote (adr/0087 §2): the paid lines' parcel, free past the
 * basket threshold or with every product free, plus a class surcharge.
 */
export async function tableQuoteOf(context: QuotedCart) {
  assertLiraShipping(context)
  const amount = await shippingQuote({
    lines: cartLinesOf(context),
    context: quoteContextOf(context),
    basis: "parcel",
    price: tableBaseOf,
  })
  return calculatedPriceOf(amount)
}

/**
 * A flat-priced option's amount (adr/0087 §2): kept in its `data.amount`,
 * kuruş, KDV in, written by our workflows only. Anything else is refused:
 * an option without a price is never free by mistake.
 */
export function flatAmountOf(optionData: Record<string, unknown> | null | undefined): Kurus {
  const amount = optionData?.["amount"]
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0) {
    throw new ValidationError("shipping.option_invalid")
  }
  return kurus(amount)
}

/** A flat-priced option for a cart: its amount, through the one quote (free past the threshold). */
export async function flatQuoteOf(optionData: Record<string, unknown>, context: QuotedCart) {
  assertLiraShipping(context)
  const amount = flatAmountOf(optionData)
  return calculatedPriceOf(
    await shippingQuote({
      lines: cartLinesOf(context),
      context: quoteContextOf(context),
      // Per order: a mixed basket pays it in full (adr/0087, the owner's answer 2)
      basis: "order",
      price: () => amount,
    })
  )
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

/**
 * Our code for a parcel at a contract carrier (adr/0035): `QT` and 14
 * characters (70 random bits), within the 20 a carrier takes, unambiguous
 * on a printed barcode.
 */
export function shipmentCode(): string {
  const bytes = randomBytes(14)
  return `QT${[...bytes].map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("")}`
}
