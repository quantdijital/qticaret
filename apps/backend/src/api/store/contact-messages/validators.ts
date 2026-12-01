import { z } from "@medusajs/framework/zod"
import { normalizeTrPhone } from "../../../lib/tr/phone"
import {
  CONTACT_FORM_SUBJECTS,
  CONTACT_LEAD_SUBJECTS,
  LEAD_MONTHLY_ORDERS,
  LEAD_PLATFORMS,
} from "../../../modules/contact-messages/models/contact-message"

// Text as typed, without control characters other than line breaks
const plain = (value: string): string => value.replace(/[^\P{Cc}\n]/gu, "").trim()
const oneLine = (value: string): string => plain(value).replace(/\s+/g, " ")

/** An optional field: absent or empty is none. */
const blankToNull = (value: string | undefined): string | null =>
  value === undefined || value === "" ? null : value

/**
 * A business's website as typed, the scheme optional ("ornek.com"): an
 * http(s) address with a dotted host, kept as its parsed form.
 */
export function websiteOf(value: string): string | null {
  const typed = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`
  let url: URL
  try {
    url = new URL(typed)
  } catch {
    return null
  }
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password ||
    !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)
  ) {
    return null
  }
  return url.href
}

const person = {
  name: z.string().transform(oneLine).pipe(z.string().min(2).max(100)),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  phone: z
    .string()
    .trim()
    .max(20)
    .optional()
    .transform((value, context) => {
      if (!value) {
        return null
      }
      const phone = normalizeTrPhone(value)
      if (!phone) {
        context.addIssue({ code: "custom", message: "contact_messages.phone_invalid" })
        return z.NEVER
      }
      return phone
    }),
}

/**
 * A contact form message (F18 D10, adr/0047). The phone is optional and
 * Turkish; the order number is what the shopper sees on their order.
 */
const ContactMessage = z
  .object({
    ...person,
    subject: z.enum(CONTACT_FORM_SUBJECTS),
    order_number: z
      .string()
      .trim()
      .regex(/^#?\d{1,12}$/)
      .transform((value) => value.replace(/^#/, ""))
      .optional()
      .transform((value) => value ?? null),
    body: z.string().transform(plain).pipe(z.string().min(10).max(3000)),
  })
  .strict()

/**
 * A lead form's message (subjects `demo`, `quote`; 2026-12-01): who asks
 * and their company, its size and platform, the service priced (a quote
 * only), the privacy notice acknowledged. The message is optional.
 */
const LeadMessage = z
  .object({
    ...person,
    subject: z.enum(CONTACT_LEAD_SUBJECTS),
    company: z.string().transform(oneLine).pipe(z.string().min(2).max(120)),
    website: z
      .string()
      .trim()
      .max(200)
      .optional()
      .transform(blankToNull)
      .transform((value, context) => {
        if (value === null) {
          return null
        }
        const website = websiteOf(value)
        if (!website) {
          context.addIssue({ code: "custom", message: "contact_messages.website_invalid" })
          return z.NEVER
        }
        return website
      }),
    monthly_orders: z.enum(LEAD_MONTHLY_ORDERS),
    current_platform: z.enum(LEAD_PLATFORMS).optional(),
    service: z
      .string()
      .transform(oneLine)
      .pipe(z.string().max(120))
      .optional()
      .transform(blankToNull),
    body: z
      .string()
      .transform(plain)
      .pipe(z.string().max(3000))
      .optional()
      .transform((value) => value ?? ""),
    consent: z.literal(true),
  })
  .strict()
  .refine((lead) => lead.subject === "quote" || lead.service === null, {
    message: "contact_messages.service_quote_only",
    path: ["service"],
  })

export const StorePostContactMessage = z.discriminatedUnion("subject", [
  ContactMessage,
  LeadMessage,
])
export type StorePostContactMessageType = z.infer<typeof StorePostContactMessage>
export type StorePostLeadMessageType = z.infer<typeof LeadMessage>
