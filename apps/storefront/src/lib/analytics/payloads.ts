import type { PriceDisplay, StoreProduct } from "@qticaret/types"
import { paidAmount } from "../views/price"
import type { AnalyticsEvent, AnalyticsItem, ListContext, PageContext } from "./events"
import { itemsValue } from "./events"

/**
 * The pages' events from what the Store API answered (docs/20, D9). The
 * price is the one the page shows, from the server: a product's is the
 * backend's display (`/store/price-display`, an automatic promotion every
 * shopper gets included, adr/0023 Ek 2026-11-05), else Medusa's calculated
 * price; a checkout line's is its total after discounts, per unit. KDV in;
 * an item's id is its variant's, as in the feeds and the backend's server
 * events.
 */

/** The page's price displays by variant id (`priceDisplays`). */
export type Displays = Readonly<Record<string, PriceDisplay>>

/**
 * An event's currency (docs/24 D1-5): said only when it is not lira, so
 * a Turkish page's events are what they always were.
 */
export const currencyField = (code?: string | null): { currency?: string } =>
  code && code.toLowerCase() !== "try" ? { currency: code.toUpperCase() } : {}

const priceOf = (amount: unknown): number | null =>
  typeof amount === "number" && Number.isFinite(amount) ? amount : null

/** Every variant of the product as an item, by variant id: the product page's context. */
export function productItems(
  product: StoreProduct,
  displays: Displays
): Record<string, AnalyticsItem> {
  return Object.fromEntries(
    (product.variants ?? []).map((variant) => [
      variant.id,
      {
        id: variant.id,
        name: product.title,
        price: paidAmount(variant, displays),
        quantity: 1,
        brand: product.brand?.name ?? null,
        variant: variant.title ?? null,
      },
    ])
  )
}

/** The product page: `view_item` of the variant shown, and its variants for "added to cart". */
export function productEvents(
  product: StoreProduct,
  selectedVariantId: string | null,
  displays: Displays,
  /** The page's market currency (`currencyOf(t)`); lira when left out. */
  currency?: string
): { events: AnalyticsEvent[]; context: PageContext } {
  const items = productItems(product, displays)
  const shown =
    (selectedVariantId ? items[selectedVariantId] : undefined) ?? Object.values(items)[0]
  return {
    events: shown
      ? [
          {
            name: "view_item",
            value: itemsValue([shown]),
            items: [shown],
            ...currencyField(currency),
          },
        ]
      : [],
    context: { items },
  }
}

/** A list of products (a category, brand, search…): each product once, at its lowest shown price. */
export function listEvent(
  listId: string,
  listName: string,
  products: readonly StoreProduct[],
  displays: Displays
): Extract<AnalyticsEvent, { name: "view_item_list" }> {
  return {
    name: "view_item_list",
    listId,
    listName,
    items: products.map((product) => {
      const prices = (product.variants ?? []).flatMap((variant) => {
        const price = paidAmount(variant, displays)
        return price === null ? [] : [price]
      })
      return {
        id: product.id,
        name: product.title,
        price: prices.length > 0 ? Math.min(...prices) : null,
        quantity: 1,
        brand: product.brand?.name ?? null,
        ...(listId.startsWith("product_category") ? { category: listName } : {}),
      }
    }),
  }
}

/**
 * The list's cards by the path they lead to, each the list's item at its
 * place (`select_item`); a product without a page of its own has no card.
 */
export function listContext(
  event: Extract<AnalyticsEvent, { name: "view_item_list" }>,
  paths: Readonly<Record<string, string>>
): ListContext {
  const links: Record<string, AnalyticsItem> = {}
  event.items.forEach((item, index) => {
    const path = paths[item.id]
    const pathname = path ? URL.parse(path, "http://shop.invalid")?.pathname : undefined
    if (pathname && !(pathname in links)) {
      links[pathname] = { ...item, index }
    }
  })
  return { id: event.listId, name: event.listName, links }
}

/**
 * The listed variants a card adds to the cart by itself (quick add), as
 * items by variant id: a list page's context for "added to cart".
 */
export function listItems(
  products: readonly StoreProduct[],
  displays: Displays,
  variantIds: readonly string[]
): Record<string, AnalyticsItem> {
  const wanted = new Set(variantIds)
  return Object.fromEntries(
    products.flatMap((product) =>
      Object.entries(productItems(product, displays)).filter(([id]) => wanted.has(id))
    )
  )
}

/** A cart or order line as the events need it. */
export interface LineFacts {
  variant_id?: string | null
  product_id?: string | null
  product_title?: string | null
  title: string
  variant_title?: string | null
  unit_price?: number | null
  /** The line's total after discounts (a cart's), KDV in. */
  total?: number | null
  quantity: number
}

export const lineItems = (lines: readonly LineFacts[]): AnalyticsItem[] =>
  lines.map((line) => ({
    id: line.variant_id ?? line.product_id ?? line.title,
    name: line.product_title ?? line.title,
    price: priceOf(line.unit_price),
    quantity: line.quantity,
    variant: line.variant_title ?? null,
  }))

/**
 * A checkout line's unit as the checkout shows it: the server's total for
 * the line, an automatic promotion taken off, over its quantity; the unit
 * price when the line has no total.
 */
function paidUnit(line: LineFacts): number | null {
  const total = priceOf(line.total)
  return total !== null && line.quantity > 0
    ? Math.round((total / line.quantity) * 100) / 100
    : priceOf(line.unit_price)
}

/** A cart's lines at the unit price the cart shows (`paidUnit`). */
export const paidItems = (lines: readonly LineFacts[]): AnalyticsItem[] =>
  lineItems(lines).map((item, index) => {
    const line = lines[index]
    return line ? { ...item, price: paidUnit(line) } : item
  })

/** The checkout's `begin_checkout`, and its cart for the payment step's signal. */
export function checkoutEvents(cart: {
  item_total: number
  items: readonly LineFacts[]
  currency_code?: string | null
}): {
  events: AnalyticsEvent[]
  context: PageContext
} {
  const items = paidItems(cart.items)
  const value = Math.round(cart.item_total * 100) / 100
  return {
    events: [{ name: "begin_checkout", value, items, ...currencyField(cart.currency_code) }],
    context: { checkout: { value, items, ...currencyField(cart.currency_code) } },
  }
}

/**
 * The order's `purchase`, as the backend's server events read it (adr/0038
 * §4): its id the transaction and event id, its total and shipping.
 */
export function purchaseEvent(order: {
  id: string
  total: number
  shipping_total: number
  items: readonly LineFacts[]
  currency_code?: string | null
}): AnalyticsEvent {
  return {
    name: "purchase",
    transactionId: order.id,
    value: order.total,
    shipping: order.shipping_total,
    items: lineItems(order.items),
    ...currencyField(order.currency_code),
  }
}
