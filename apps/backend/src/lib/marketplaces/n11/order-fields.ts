import { z } from "@medusajs/framework/zod"
import type { RemoteAddress } from "../adapter"

/**
 * The buyer's addresses in N11's package answer, and the line statuses
 * that close a line; the line's money, name, discounts, commission and KDV
 * and the carrier are read in `orders.ts`. developer.n11.com lists these
 * fields in prose without a full sample; the names below are read
 * leniently (two spellings where they may differ) and are to be confirmed
 * on a real account (F16). The buyer's e-mail, TCKN and tax number are
 * never read: the schema leaves them out, nothing is logged.
 */

const text = (max: number) => z.string().max(max).nullish()

export const n11AddressSchema = z.object({
  fullName: text(400),
  name: text(400),
  firstName: text(200),
  lastName: text(200),
  companyName: text(300),
  address: text(2000),
  fullAddress: text(2000),
  city: text(200),
  district: text(200),
  neighborhood: text(200),
  postalCode: text(20),
  countryCode: text(4),
  gsm: text(40),
  phone: text(40),
})

type N11Address = z.infer<typeof n11AddressSchema>

const filled = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === "" ? null : trimmed
}

/** A full name split at its last space: N11 gives one field where Medusa keeps two. */
function namesOf(row: N11Address): { firstName: string; lastName: string } {
  const first = filled(row.firstName)
  const last = filled(row.lastName)
  if (first || last) {
    return { firstName: first ?? "", lastName: last ?? "" }
  }
  const whole = filled(row.fullName) ?? filled(row.name) ?? ""
  const cut = whole.lastIndexOf(" ")
  return cut > 0
    ? { firstName: whole.slice(0, cut), lastName: whole.slice(cut + 1) }
    : { firstName: whole, lastName: "" }
}

export function n11AddressOf(row: N11Address | null | undefined): RemoteAddress | null {
  if (!row) {
    return null
  }
  const line1 = filled(row.address) ?? filled(row.fullAddress)
  if (!line1 && !filled(row.city)) {
    return null
  }
  return {
    ...namesOf(row),
    company: filled(row.companyName),
    line1: line1 ?? "",
    line2: filled(row.neighborhood),
    city: row.city?.trim() ?? "",
    district: filled(row.district),
    postalCode: filled(row.postalCode),
    countryCode: (row.countryCode ?? "TR").toLowerCase(),
    phone: filled(row.gsm) ?? filled(row.phone),
  }
}

/** The line statuses after which a line no longer ships. */
export const N11_CLOSED_LINE = /^(cancelled|unsupplied|returned)$/i

export { filled as n11Filled }
