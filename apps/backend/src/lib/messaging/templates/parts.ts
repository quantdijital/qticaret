import { renderEmail } from "./layout"
import type { EmailBlock } from "./layout"
import type { Brand, EmailContent, EmailContext } from "./types"

/**
 * A transactional e-mail in parts (docs/27 M3, işlem gövdeleri): what the
 * template itself knows (the order's lines, the parcel's tracking, the
 * invoice's link) as named parts. The classic layout draws them in their
 * order, as it always did; the block editor offers each as a system block
 * the shop may move but never remove, between blocks of its own.
 */

/** Every part a template may have; the panel names each (`bulkMessages.design.system.*`). */
export const BODY_PARTS = [
  // The title and the opening words: the shop's own words where it wrote some
  "message",
  "payment",
  "order_summary",
  "order_link",
  "tracking",
  "parcel_contents",
  "returns_info",
  "invoice_link",
  // Returns: the lines asked about, how to send them, what was paid back or refused
  "return_lines",
  "return_code",
  "refund",
  "refused_lines",
  "return_again",
  // A payment link: what is to be paid, and the link
  "pay_items",
  "pay_link",
  // Bookings: the departures, the cancel terms, the voucher
  "departures",
  "cancel_terms",
  "voucher",
  // A gift card: the sender's words, the codes, how to spend them
  "gift_message",
  "gift_cards",
  "gift_how_to",
  // Staff's note on an order; a failed payment's way back to the cart
  "staff_note",
  "cart_link",
  // Account: the reset link, the verification code, the invitation to open an account
  "reset_link",
  "verify_code",
  "account_invite",
  // Stock alerts: the confirmation link, the product's page
  "confirm_link",
  "product_link",
] as const
export type BodyPart = (typeof BODY_PARTS)[number]

export const isBodyPart = (value: string): value is BodyPart =>
  (BODY_PARTS as readonly string[]).includes(value)

/** One send's words and parts; a part with nothing to say this time is an empty list. */
export interface BuiltBody {
  subject: string
  preheader: string
  heading: string
  parts: Partial<Record<BodyPart, EmailBlock[]>>
  /** Why the recipient gets it; a transactional e-mail has no way out to offer. */
  footer: string
}

export interface BodyParts<V> {
  /** The parts in the classic order, `message` first. */
  names: readonly BodyPart[]
  build: (vars: V, brand: Brand, context?: EmailContext) => BuiltBody
}

/** The blocks of a part this send, `message`'s without its title (the layout draws that). */
export const partBlocks = (built: BuiltBody, part: BodyPart): EmailBlock[] =>
  built.parts[part] ?? []

/** The e-mail as it always was: the parts in their order in the layout every template shares. */
export function classicEmail<V>(body: BodyParts<V>) {
  return (vars: V, brand: Brand, context?: EmailContext): EmailContent => {
    const built = body.build(vars, brand, context)
    return renderEmail(brand, {
      subject: built.subject,
      preheader: built.preheader,
      heading: built.heading,
      blocks: body.names.flatMap((name) => partBlocks(built, name)),
      footer: built.footer,
    })
  }
}
