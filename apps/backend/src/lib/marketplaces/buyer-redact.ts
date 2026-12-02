import type { RemoteAddress, RemoteOrder } from "./adapter"

/**
 * An order or package issue's text without the buyer (docs/entegrasyonlar/
 * pazaryeri-standardi.md §2 "Metni kim görür", #640 review D4): the issue
 * list and its e-mail reach staff who may not open the order, so the
 * buyer's name, address, phone, e-mail and T.C. kimlik no are taken out
 * before the text is stored. The buyer is read only on the order's own
 * page.
 */

const MASK = "•••"

const EMAIL = /[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[^\s@<>()"',;:]+/g
// A phone, a TCKN or a VKN: ten or more digits, spaces and dashes allowed between them
const LONG_NUMBER = /\+?\d(?:[\s-]?\d){9,}/g

const valuesOf = (address: RemoteAddress | null | undefined): string[] =>
  address
    ? [
        address.firstName,
        address.lastName,
        address.company ?? "",
        address.line1,
        address.line2 ?? "",
        address.phone ?? "",
      ]
    : []

/** The buyer's own words in the order: every one of them is masked wherever it shows. */
export function buyerValuesOf(order: Pick<RemoteOrder, "shippingAddress" | "billingAddress">) {
  return [...valuesOf(order.shippingAddress), ...valuesOf(order.billingAddress)]
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .sort((a, b) => b.length - a.length)
}

const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export function stripBuyerData(text: string, buyerValues: readonly string[] = []): string {
  let out = text.replace(EMAIL, MASK).replace(LONG_NUMBER, MASK)
  for (const value of buyerValues) {
    // A short name (Ay, Su) only as a word of its own: inside other words it is not the buyer (review D5)
    const pattern =
      value.length >= 3 ? escaped(value) : `(?<![\\p{L}\\p{N}])${escaped(value)}(?![\\p{L}\\p{N}])`
    out = out.replace(new RegExp(pattern, "giu"), MASK)
  }
  return out
}
