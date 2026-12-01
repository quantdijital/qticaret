"use server"

import { z } from "zod"
import type { PlaceOrderResult } from "@qticaret/ui"
import { LEAD_MONTHLY_ORDERS, LEAD_PLATFORMS } from "@/lib/views/contact-lead"
import { gateAsk, gated } from "@/lib/store-api/gate"
import { isStoreApiError } from "@/lib/store-api/errors"
import { storeCall } from "@/lib/store-api/server"

// `kvkk`: a guest's data request (adr/0047 Ek 2026-11-02); a customer asks from the account too
const SUBJECTS = ["order", "product", "return", "payment", "kvkk", "other"] as const

const optional = (schema: z.ZodString) =>
  z
    .literal("")
    .transform(() => undefined)
    .or(schema.optional())

const person = {
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  phone: optional(z.string().trim().max(20)),
}

// The backend checks it all again; this keeps a malformed form from costing a call
const Message = z.object({
  ...person,
  subject: z.enum(SUBJECTS),
  order_number: optional(
    z
      .string()
      .trim()
      .regex(/^#?\d{1,12}$/)
  ),
  body: z.string().trim().min(10).max(3000),
})

/**
 * A lead form (a demo or a quote, 2026-12-01): the company and its size,
 * the privacy box ticked (checked here too, `required` is no proof).
 */
const Lead = z.object({
  ...person,
  subject: z.enum(["demo", "quote"]),
  company: z.string().trim().min(2).max(120),
  website: optional(z.string().trim().max(200)),
  monthly_orders: z.enum(LEAD_MONTHLY_ORDERS),
  current_platform: z
    .enum(LEAD_PLATFORMS)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  service: optional(z.string().trim().max(120)),
  body: optional(z.string().trim().max(3000)),
  consent: z.literal("on").transform(() => true as const),
})

const LEAD_SUBJECTS: readonly unknown[] = ["demo", "quote"]

function failure(error: unknown, lead: boolean): string {
  if (!isStoreApiError(error)) {
    return "contact.failed"
  }
  if (error.status === 429) {
    return "contact.rate_limited"
  }
  if (error.messageKey === "messaging.email_domain_refuses") {
    return "contact.email_domain"
  }
  if (error.status === 400) {
    if (error.messageKey?.includes("phone")) {
      return "contact.phone_invalid"
    }
    if (error.messageKey?.includes("website")) {
      return "contact.website_invalid"
    }
    return lead ? "contact.lead_invalid" : "contact.invalid"
  }
  return "contact.failed"
}

/** What went wrong in the form's own words: the phone, the website, else the fields. */
function refusal(field: PropertyKey | undefined, lead: boolean): string {
  if (field === "phone") {
    return "contact.phone_invalid"
  }
  if (field === "website") {
    return "contact.website_invalid"
  }
  return lead ? "contact.lead_invalid" : "contact.invalid"
}

/**
 * The contact form (adr/0047): kept by the backend, answered by the shop
 * by e-mail; a lead form's (subjects `demo`, `quote`) the same way.
 */
export async function sendContact(
  _state: PlaceOrderResult,
  form: FormData
): Promise<PlaceOrderResult> {
  const fields = Object.fromEntries(form)
  const lead = LEAD_SUBJECTS.includes(fields["subject"])
  const parsed = lead ? Lead.safeParse(fields) : Message.safeParse(fields)
  if (!parsed.success) {
    return { ok: false, error: refusal(parsed.error.issues[0]?.path[0], lead), challenge: null }
  }
  // The bot checks' answers go as headers (`gated`), never in the message
  const message = parsed.data
  try {
    await storeCall("/store/contact-messages", {
      method: "POST",
      body: message,
      ...gated(form),
    })
  } catch (error) {
    const asked = gateAsk(error)
    if (asked) {
      return asked
    }
    return { ok: false, error: failure(error, lead), challenge: null }
  }
  return { ok: true, error: null, challenge: null }
}
