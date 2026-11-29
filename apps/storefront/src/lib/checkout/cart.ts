import "server-only"
import { cartIdFromCookie } from "../cart/cookie"
import { isNotFound } from "../store-api/errors"
import { storeGet } from "../store-api/server"

export interface CheckoutAddress {
  first_name: string | null
  last_name: string | null
  phone: string | null
  address_1: string | null
  address_2: string | null
  city: string | null
  province: string | null
  postal_code: string | null
  country_code: string | null
}

export interface CheckoutCartLine {
  id: string
  /** For the conversion events (docs/20): the item's id and name as the server events give them. */
  variant_id?: string | null
  product_title?: string | null
  unit_price?: number | null
  /** The line's product, for its page in the summary (`productPathsOf`). */
  product_id?: string | null
  title: string
  subtitle: string | null
  variant_title: string | null
  thumbnail: string | null
  quantity: number
  total: number
  /** The KDV in `total` (Medusa's): a wholesaler's line is shown without it (ADR-0068 §5). */
  tax_total?: number | null
  /** The server's records on the line: its add-on picks (`qt_addons`, adr/0052). */
  metadata?: Record<string, unknown> | null
  /** False for a digital or service line, a gift card's too (adr/0076 §6); absent: shipped. */
  requires_shipping?: boolean | null
}

export interface CheckoutCart {
  id: string
  /** Its region and currency (docs/24 D1-5): the URL's market, or lira for a Turkish address. */
  region_id?: string
  currency_code?: string
  email: string | null
  completed_at: string | null
  shipping_address: CheckoutAddress | null
  shipping_methods: { id: string; shipping_option_id: string | null; name: string; total: number }[]
  items: CheckoutCartLine[]
  original_item_total: number
  item_total: number
  /** Items before discounts without KDV, and the KDV on them after (Medusa's; ADR-0068 §5). */
  item_subtotal?: number | null
  item_tax_total?: number | null
  shipping_total: number
  /** What gift cards and store credit take off (F4.8); `total` is after it. */
  credit_line_total?: number | null
  total: number
  /** The server's records on the cart: a payment link's mark (`qt_payment_link`, adr/0051). */
  metadata?: Record<string, unknown> | null
  /** The codes on the cart (automatic campaigns have none to show). */
  promotions?: { code: string | null; is_automatic?: boolean | null }[] | null
}

const ADDRESS = [
  "first_name",
  "last_name",
  "phone",
  "address_1",
  "address_2",
  "city",
  "province",
  "postal_code",
  "country_code",
]

const FIELDS = [
  "id",
  "region_id",
  "currency_code",
  "email",
  "completed_at",
  "metadata",
  ...ADDRESS.map((field) => `shipping_address.${field}`),
  "shipping_methods.id",
  "shipping_methods.shipping_option_id",
  "shipping_methods.name",
  "shipping_methods.total",
  "items.id",
  "items.variant_id",
  "items.product_id",
  "items.product_title",
  "items.unit_price",
  "items.title",
  "items.subtitle",
  "items.variant_title",
  "items.thumbnail",
  "items.quantity",
  "items.total",
  "items.tax_total",
  "items.metadata",
  "items.requires_shipping",
  "original_item_total",
  "item_total",
  "item_subtotal",
  "item_tax_total",
  "shipping_total",
  "credit_line_total",
  "total",
  "promotions.code",
  "promotions.is_automatic",
].join(",")

/** The shopper's open cart with what checkout needs; null when there is none to pay. */
export async function checkoutCart(): Promise<CheckoutCart | null> {
  const id = await cartIdFromCookie()
  if (!id) {
    return null
  }
  try {
    const { cart } = await storeGet<{ cart: CheckoutCart }>(
      `/store/carts/${encodeURIComponent(id)}`,
      {
        fields: FIELDS,
      }
    )
    return cart.completed_at ? null : cart
  } catch (error) {
    if (isNotFound(error)) {
      return null
    }
    throw error
  }
}

/**
 * Every field the address step asks for is on the cart: a Turkish
 * address's neighbourhood and province, a foreign one's (docs/24 §3 D1)
 * city alone (its second line and state are the shopper's to leave out).
 */
export function addressComplete(cart: CheckoutCart): boolean {
  const address = cart.shipping_address
  const country = address?.country_code?.toLowerCase()
  const foreign = Boolean(country && country !== "tr")
  return Boolean(
    cart.email &&
    address?.first_name &&
    address.last_name &&
    address.phone &&
    address.address_1 &&
    (foreign || address.address_2) &&
    address.city &&
    (foreign || address.province)
  )
}
