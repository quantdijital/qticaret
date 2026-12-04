import { hashPii } from "@qticaret/server-kit"
import type { SourceAddress, SourceCustomer } from "../types"
import { gmtDate } from "./records"
import type { WooAddress, WooCustomer, WooOrder } from "./records"

/**
 * WooCommerce's customers and guest buyers as the common records (adr/0042
 * §5): Turkish addresses only (a foreign one is counted, never dropped
 * silently), the province from WooCommerce's state code, the registration
 * date kept. The shop's own staff (WordPress roles that run the site) are
 * no customers: counted and left out.
 */

// WooCommerce's Turkish states (i18n/states.php): TR01 … TR81, the plate codes
const PROVINCES = [
  "Adana", "Adıyaman", "Afyonkarahisar", "Ağrı", "Amasya", "Ankara", "Antalya", "Artvin",
  "Aydın", "Balıkesir", "Bilecik", "Bingöl", "Bitlis", "Bolu", "Burdur", "Bursa", "Çanakkale",
  "Çankırı", "Çorum", "Denizli", "Diyarbakır", "Edirne", "Elazığ", "Erzincan", "Erzurum",
  "Eskişehir", "Gaziantep", "Giresun", "Gümüşhane", "Hakkari", "Hatay", "Isparta", "Mersin",
  "İstanbul", "İzmir", "Kars", "Kastamonu", "Kayseri", "Kırklareli", "Kırşehir", "Kocaeli",
  "Konya", "Kütahya", "Malatya", "Manisa", "Kahramanmaraş", "Mardin", "Muğla", "Muş",
  "Nevşehir", "Niğde", "Ordu", "Rize", "Sakarya", "Samsun", "Siirt", "Sinop", "Sivas",
  "Tekirdağ", "Tokat", "Trabzon", "Tunceli", "Şanlıurfa", "Uşak", "Van", "Yozgat", "Zonguldak",
  "Aksaray", "Bayburt", "Karaman", "Kırıkkale", "Batman", "Şırnak", "Bartın", "Ardahan",
  "Iğdır", "Yalova", "Karabük", "Kilis", "Osmaniye", "Düzce",
] as const // prettier-ignore

/** `TR34` → İstanbul; a plugin's own spelling (the name itself) kept as written. */
export function provinceOf(state: string | null | undefined): string | null {
  const text = state?.trim() ?? ""
  const code = /^TR(\d{2})$/i.exec(text)?.[1]
  if (code) {
    return PROVINCES[Number(code) - 1] ?? null
  }
  return text === "" ? null : text
}

/** WordPress roles that run the shop: never moved as customers. */
export const STAFF_ROLES: ReadonlySet<string> = new Set([
  "administrator",
  "shop_manager",
  "editor",
  "author",
  "contributor",
])

const filled = (value: string | null | undefined): string | null => {
  const text = value?.trim() ?? ""
  return text === "" ? null : text
}

/** Whether an address says anything at all (WooCommerce keeps an empty one). */
const blank = (address: WooAddress | null | undefined): boolean =>
  !address || ![address.address_1, address.city, address.state].some((part) => filled(part))

/**
 * Turkish: WooCommerce's `TR`; a blank country with a Turkish state code
 * too (a site whose checkout hides the country field).
 */
const turkish = (address: WooAddress): boolean => {
  const country = filled(address.country)?.toUpperCase()
  return country === "TR" || (country === undefined && /^TR\d{2}$/i.test(address.state ?? ""))
}

function addressOf(address: WooAddress): SourceAddress {
  return {
    first_name: filled(address.first_name),
    last_name: filled(address.last_name),
    company: filled(address.company),
    address_1: filled(address.address_1),
    address_2: filled(address.address_2),
    city: filled(address.city),
    province: provinceOf(address.state),
    postal_code: filled(address.postcode),
    phone: filled(address.phone),
  }
}

/** The person's Turkish addresses (one kept when billing and shipping are alike) and how many foreign. */
export function addressesOf(...given: (WooAddress | null | undefined)[]): {
  addresses: SourceAddress[]
  foreign: number
} {
  const seen = new Set<string>()
  const addresses: SourceAddress[] = []
  let foreign = 0
  for (const address of given) {
    if (!address || blank(address)) {
      continue
    }
    if (!turkish(address)) {
      foreign += 1
      continue
    }
    const mapped = addressOf(address)
    const key = JSON.stringify({ ...mapped, phone: null })
    if (!seen.has(key)) {
      seen.add(key)
      addresses.push(mapped)
    }
  }
  return { addresses, foreign }
}

export type CustomerOutcome =
  | { customer: SourceCustomer; foreign: number; staff?: undefined }
  | { customer?: undefined; foreign: 0; staff: true }

/** A WooCommerce customer as the common record, or a staff account left out. */
export function customerOf(raw: WooCustomer): CustomerOutcome {
  if (STAFF_ROLES.has((raw.role ?? "").trim().toLowerCase())) {
    return { foreign: 0, staff: true }
  }
  const { addresses, foreign } = addressesOf(raw.billing, raw.shipping)
  return {
    customer: {
      source_key: String(raw.id),
      email: raw.email.trim(),
      first_name: filled(raw.first_name) ?? filled(raw.billing?.first_name),
      last_name: filled(raw.last_name) ?? filled(raw.billing?.last_name),
      phone: filled(raw.billing?.phone),
      addresses,
      // WooCommerce records no dated consent to commercial messages (adr/0042 §5)
      marketing: null,
      created_at: gmtDate(raw.date_created_gmt),
    },
    foreign,
  }
}

const emailKey = (email: string) => email.trim().toLowerCase()

/**
 * A guest buyer's key: their e-mail's keyed digest (the platform's PII key,
 * as an erased person's), never the address itself nor a digest anyone
 * could recompute from a list of addresses.
 */
export const guestKeyOf = (email: string, key: Buffer): string =>
  `guest:${hashPii(emailKey(email), key, "migration.guest")}`

/** Whether a source key is a guest buyer's: such a customer has no account and is never invited. */
export const isGuestKey = (key: string): boolean => key.startsWith("guest:")

/**
 * The buyer of a guest order (`customer_id: 0`) as an account-less
 * customer, from its billing details; none without an e-mail.
 */
export function guestOf(order: WooOrder, key: Buffer): CustomerOutcome | null {
  const email = filled(order.billing?.email)
  if (order.customer_id !== 0 || !email) {
    return null
  }
  const { addresses, foreign } = addressesOf(order.billing, order.shipping)
  return {
    customer: {
      source_key: guestKeyOf(email, key),
      email,
      first_name: filled(order.billing?.first_name),
      last_name: filled(order.billing?.last_name),
      phone: filled(order.billing?.phone),
      addresses,
      marketing: null,
      created_at: null,
    },
    foreign,
  }
}
