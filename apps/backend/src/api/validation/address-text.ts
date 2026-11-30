import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { rejectRequest } from "../http/reject"

/**
 * The most each address line takes, as the hosted checkout's buyer
 * (`lib/payments/checkout.ts`): a payment provider's form and a shipping
 * label print them as they are. `company` and `address_name` are not sent
 * to a provider; they get the longest line's limit.
 */
export const ADDRESS_TEXT_MAX: Readonly<Record<string, number>> = {
  first_name: 60,
  last_name: 60,
  phone: 20,
  company: 200,
  address_name: 200,
  address_1: 200,
  address_2: 200,
  city: 60,
  province: 60,
  postal_code: 10,
}

/** A control or format character (a NUL, a line break, a zero-width space, a bidi override). */
const CONTROL_CHARACTER = /[\p{Cc}\p{Cf}]/u

/** The first address field the rules refuse, with its error key; null when all pass. */
export function addressTextIssue(
  body: Record<string, unknown>
): { field: string; code: string } | null {
  for (const [field, max] of Object.entries(ADDRESS_TEXT_MAX)) {
    const value = body[field]
    if (typeof value !== "string") {
      continue
    }
    if (CONTROL_CHARACTER.test(value)) {
      return { field, code: "tr_address.control_character" }
    }
    if (value.trim().length > max) {
      return { field, code: "tr_address.field_too_long" }
    }
  }
  return null
}

/**
 * A customer's own address book through the Store API (any country: a
 * Turkish shopper's Turkish address too): no control or format character
 * in a line and the checkout's lengths, so an address written straight to
 * the API reads as the storefront's forms would have sent it. Runs after
 * Medusa's own body check, on `req.validatedBody`.
 */
export function refuseAddressText(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
): void {
  const body = req.validatedBody
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    next()
    return
  }
  const issue = addressTextIssue(body as Record<string, unknown>)
  if (!issue) {
    next()
    return
  }
  rejectRequest(
    req,
    res,
    400,
    { type: "invalid_data", message: issue.code, issues: [issue] },
    "address_text_invalid"
  )
}
