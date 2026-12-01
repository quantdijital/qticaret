import { MedusaService } from "@medusajs/framework/utils"
import { decryptPii, encryptPii, hashPii, parseKey } from "@qticaret/server-kit"
import { ValidationError } from "../../lib/errors"
import { normalizeRecipient } from "../../lib/messaging/recipients"
import { normalizeTrPhone } from "../../lib/tr/phone"
import {
  CONTACT_STATUSES,
  CONTACT_SUBJECTS,
  ContactMessage,
  type LEAD_MONTHLY_ORDERS,
  type LEAD_PLATFORMS,
} from "./models/contact-message"

export { CONTACT_STATUSES, CONTACT_SUBJECTS }

export interface ContactMessagesOptions {
  hashKey: string
  encryptionKey: string
}

export type ContactSubject = (typeof CONTACT_SUBJECTS)[number]

/**
 * What a booking request asks for (adr/0076 Ek 2026-11-23): one departure,
 * a day or a month, or none (the dates are open); how many people. No
 * person's data: it stays in the open.
 */
export interface BookingRequestDetails {
  slot_id?: string
  /** YYYY-MM-DD */
  date?: string
  /** YYYY-MM */
  month?: string
  adults: number
  children?: number
}

/**
 * What a lead form asks beside the message (subjects `demo`, `quote`): the
 * business's size and platform, the privacy notice acknowledged (its
 * published version then, and when; security review 2026-12-01, B1). No
 * person's data: the company, website and service are sealed.
 */
export interface LeadDetails {
  monthly_orders: (typeof LEAD_MONTHLY_ORDERS)[number]
  current_platform?: (typeof LEAD_PLATFORMS)[number]
  consent: true
  /** Null: the shop had published no privacy notice. */
  privacy_version?: number | null
  /** ISO. */
  consented_at?: string
}

/** What the person wrote: sealed at rest, opened for the panel. */
export interface ContactContent {
  name: string
  /** Empty only on a booking request left with a phone. */
  email: string
  phone: string | null
  body: string
  /** A lead's company and website (subjects `demo`, `quote`), a quote's service. */
  company?: string
  website?: string | null
  service?: string
}

export interface ReceiveInput extends ContactContent {
  subject: ContactSubject
  order_number: string | null
  customer_id: string | null
  /** A booking request's product and what it asks for (subject `booking`). */
  product_id?: string | null | undefined
  details?: BookingRequestDetails | LeadDetails | null | undefined
}

const SEAL = "contact-messages.content"
const HASH = "contact-messages.email"
const PHONE_HASH = "contact-messages.phone"

/** Contact messages (F18 D10, adr/0047): kept sealed, answered from the panel. */
class ContactMessagesModuleService extends MedusaService({ ContactMessage }) {
  private readonly hashKey: Buffer
  private readonly encryptionKey: Buffer

  constructor(container: Record<string, unknown>, options: ContactMessagesOptions) {
    // eslint-disable-next-line prefer-rest-params -- MedusaService needs every constructor argument
    super(...arguments)
    this.hashKey = parseKey(options.hashKey, "contact-messages hashKey")
    this.encryptionKey = parseKey(options.encryptionKey, "contact-messages encryptionKey")
  }

  /** The keyed hash a person's address is found by; null for no address. */
  emailHashOf(email: string): string | null {
    const normalized = normalizeRecipient("email", email)
    return normalized ? hashPii(normalized, this.hashKey, HASH) : null
  }

  /** The keyed hash a person's phone is found by (E.164 first); null for none or not Turkish. */
  phoneHashOf(phone: string): string | null {
    const normalized = normalizeTrPhone(phone)
    return normalized ? hashPii(normalized, this.hashKey, PHONE_HASH) : null
  }

  async receive(input: ReceiveInput): Promise<{ id: string }> {
    // A booking request may come with a phone only; a message is answered by e-mail
    const optional = input.subject === "booking" && input.email === "" && Boolean(input.phone)
    const email = optional ? "" : normalizeRecipient("email", input.email)
    if (email === null || (!optional && !email)) {
      throw new ValidationError("messaging.recipient_invalid", { field: "email" })
    }
    const content: ContactContent = {
      name: input.name,
      email,
      phone: input.phone,
      body: input.body,
      // A lead's company, website and service stay sealed with the rest (PII)
      ...(input.company === undefined ? {} : { company: input.company }),
      ...(input.website === undefined ? {} : { website: input.website }),
      ...(input.service === undefined ? {} : { service: input.service }),
    }
    const created = await this.createContactMessages({
      customer_id: input.customer_id,
      subject: input.subject,
      order_number: input.order_number,
      product_id: input.product_id ?? null,
      details: (input.details ?? null) as Record<string, unknown> | null,
      email_hash: email ? hashPii(email, this.hashKey, HASH) : null,
      // A KVKK request finds a message by its phone too (adr/0076 Ek 2026-11-23, O1)
      phone_hash: input.phone ? this.phoneHashOf(input.phone) : null,
      sealed: encryptPii(JSON.stringify(content), this.encryptionKey, SEAL),
      status: "new",
    })
    return { id: created.id }
  }

  /** What a message says; a seal that does not open (a changed key) reads empty. */
  open(sealed: string): ContactContent {
    try {
      return JSON.parse(decryptPii(sealed, this.encryptionKey, SEAL)) as ContactContent
    } catch {
      return { name: "", email: "", phone: null, body: "" }
    }
  }
}

export default ContactMessagesModuleService
