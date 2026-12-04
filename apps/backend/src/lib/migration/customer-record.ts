import { normalizeTrPhone } from "../tr/phone"
import { cleanText } from "./legacy-order"
import type { SourceAddress, SourceCustomer } from "./types"

/**
 * A moved customer as the platform writes it, whatever the source (sheet,
 * WordPress, Shopify, WooCommerce): free text without control characters
 * or bidi overrides (an imported name never turns the panel's text
 * around), an e-mail with any of them refused, not repaired.
 */

// A plain e-mail shape: the platform's own forms are stricter, a migration only weeds out junk
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/
// Controls and invisible format characters (bidi marks, zero-width): never in an address we write to
const HIDDEN = /[\p{Cc}\p{Cf}]/u

export const emailKey = (email: string): string => email.trim().toLowerCase()

// ILIKE's own characters, taken literally
const likeLiteral = (value: string): string => value.replace(/[\\%_]/g, (char) => `\\${char}`)

/**
 * A customer filter for any of these e-mails whatever their case: the
 * customer module keeps an address as it was written (`Elif@…`), the
 * claim compares lower-cased (`migration-claim`), so every match here
 * does too. Callers key the rows by `emailKey`.
 */
export const anyEmailOf = (emails: readonly string[]) => ({
  $or: [...new Set(emails.map(emailKey))].map((email) => ({
    email: { $ilike: likeLiteral(email) },
  })),
})

/** Whether the platform takes the address as a moved customer's e-mail. */
export const usableEmail = (email: string): boolean =>
  EMAIL.test(email.trim()) && !HIDDEN.test(email)

/** Free text as kept: cleaned, trimmed, nothing left → null. */
export const cleanField = (value: string | null | undefined): string | null => {
  const text = cleanText(value ?? "").trim()
  return text === "" ? null : text
}

/**
 * A Turkish number as the platform keeps it (E.164, as the storefront's
 * forms write it); one it cannot read as Turkish is kept as given, cleaned.
 */
export const phoneOf = (phone: string | null | undefined): string | null => {
  const text = cleanField(phone)
  return text ? (normalizeTrPhone(text) ?? text) : null
}

export const addressOf = (address: SourceAddress) => ({
  first_name: cleanField(address.first_name),
  last_name: cleanField(address.last_name),
  company: cleanField(address.company),
  address_1: cleanField(address.address_1),
  address_2: cleanField(address.address_2),
  city: cleanField(address.city),
  province: cleanField(address.province),
  postal_code: cleanField(address.postal_code),
  phone: phoneOf(address.phone),
  country_code: "tr",
})

/** What the customer module is given for a new, account-less customer. */
export const customerDataOf = (customer: SourceCustomer) => ({
  email: emailKey(customer.email),
  first_name: cleanField(customer.first_name),
  last_name: cleanField(customer.last_name),
  phone: phoneOf(customer.phone),
  addresses: customer.addresses.map(addressOf),
  // When they joined the old shop (a sheet's or WooCommerce's registration date)
  ...(customer.created_at ? { metadata: { member_since: customer.created_at.toISOString() } } : {}),
})
