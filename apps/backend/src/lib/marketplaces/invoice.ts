import { createHmac, hkdfSync } from "node:crypto"
import { parseKey, safeEqual } from "@qticaret/server-kit"
import { parseEnv } from "../env"
import type { Capabilities, PackageStage } from "./adapter"
import { CLOSED_STAGES } from "./stages"

/**
 * A marketplace order's invoice (T-P7b; docs/entegrasyonlar/pazaryeri.md
 * §5, pazaryeri-standardi.md §2, owner 2026-12-01). Two ways, the
 * channel's setting (`invoice_by`):
 *
 * - `ours`: our e-invoice (Paraşüt, BirFatura, the shop's program writing
 *   back) issues it once a package is picked; its number goes as Invoiced
 *   and its document as the channel takes it (`invoice_delivery`): a
 *   lasting link to its PDF (`/marketplace-invoices/<token>`), or the PDF.
 * - `external`: the shop invoices elsewhere and types the number on the
 *   order screen, a PDF beside it if it likes; the PDF goes as a file.
 *
 * An order abroad (not in lira, or shipped outside Türkiye) is invoiced
 * elsewhere whatever the setting says (owner, 2026-12-01).
 */

export const INVOICE_BY = ["ours", "external"] as const
export type InvoiceBy = (typeof INVOICE_BY)[number]

export const INVOICE_DELIVERY = ["link", "file"] as const
export type InvoiceDelivery = (typeof INVOICE_DELIVERY)[number]

/** The documents a channel takes. */
export function invoiceDocsOf(capabilities: Pick<Capabilities, "invoice">): InvoiceDelivery[] {
  switch (capabilities.invoice) {
    case "link_file":
      return ["link", "file"]
    case "link":
      return ["link"]
    case "file":
      return ["file"]
    case "none":
      return []
  }
}

/**
 * What our invoice is sent as: the setting's way when the channel takes
 * it and (a link) the instance has a public https address; else the other
 * way the channel takes; null when none.
 */
export function deliveryFor(
  wanted: InvoiceDelivery,
  docs: readonly InvoiceDelivery[],
  linkPossible: boolean
): InvoiceDelivery | null {
  const usable = docs.filter((doc) => doc !== "link" || linkPossible)
  return usable.includes(wanted) ? wanted : (usable[0] ?? null)
}

/** Whether the order is invoiced abroad: not in lira, or shipped outside Türkiye. */
export function isAbroad(order: {
  currency_code?: string | null
  shipping_address?: { country_code?: string | null } | null
}): boolean {
  const currency = (order.currency_code ?? "").toLowerCase()
  const country = (order.shipping_address?.country_code ?? "tr").toLowerCase()
  return currency !== "try" || country !== "tr"
}

export interface InvoiceDocState {
  stage: string
  superseded_by: string | null
  last_pushed_status: string | null
  invoice_number: string | null
  invoice_doc: string | null
  invoice_link_sent_at: Date | string | null
}

// Where a package has been invoiced on the marketplace, or gone past it
const PAST_INVOICED: ReadonlySet<PackageStage> = new Set([
  "invoiced",
  "shipped",
  "delivered",
  "undelivered",
  "returned",
])

/**
 * Whether the package's invoice document is due now: one waits, not sent,
 * its number told first (Invoiced pushed or read), the package live.
 */
export function invoiceDocDue(row: InvoiceDocState): boolean {
  if (!row.invoice_doc || row.invoice_link_sent_at || !row.invoice_number) {
    return false
  }
  const stage = row.stage as PackageStage
  if (row.superseded_by || CLOSED_STAGES.has(stage)) {
    return false
  }
  return (
    PAST_INVOICED.has(stage) ||
    row.last_pushed_status === "invoiced" ||
    row.last_pushed_status === "tracking"
  )
}

/** Where the public invoice link leads (`api/marketplace-invoices/[token]`). */
export const INVOICE_LINK_PATH = "/marketplace-invoices"

/**
 * The links' own key, derived from `PII_HASH_KEY` by HKDF under a label of
 * its own (PR #648 review D4): a link's MAC is never a value the phone and
 * e-mail hashes could also produce, and no new secret is to be kept. A
 * rotated `PII_HASH_KEY` breaks every link sent so far (docs/04 "Anahtar
 * döndürme").
 */
const keyOf = (): Buffer =>
  Buffer.from(
    hkdfSync(
      "sha256",
      parseKey(parseEnv().PII_HASH_KEY, "PII_HASH_KEY"),
      Buffer.alloc(0),
      "qticaret:marketplace-invoice-link:v1",
      32
    )
  )

const macOf = (key: Buffer, invoiceId: string): string =>
  createHmac("sha256", key)
    .update(`marketplace-invoice:v1:${invoiceId}`, "utf8")
    .digest("base64url")

/**
 * `<invoice id>.<mac>`: opens that invoice's PDF, without a session and
 * without an end (the marketplace shows it to the buyer for as long as it
 * keeps the order). It answers nothing once the invoice is cancelled, its
 * package no longer carries it, or the buyer's data was erased (the
 * package's `invoice_link_revoked_at`, PR #648 review D1).
 */
export function invoiceLinkToken(invoiceId: string, key = keyOf()): string {
  return `${invoiceId}.${macOf(key, invoiceId)}`
}

/** The invoice a token names, or null when it is not one of ours. */
export function invoiceOfLinkToken(token: string, key = keyOf()): string | null {
  const match = /^(inv_[A-Za-z0-9]{1,40})\.([\w-]{43})$/.exec(token)
  if (!match?.[1] || !match[2]) {
    return null
  }
  return safeEqual(match[2], macOf(key, match[1])) ? match[1] : null
}

/** The link, on the backend's public https address; null where it has none. */
export function invoiceLinkUrl(invoiceId: string, backend = parseEnv().BACKEND_URL): string | null {
  if (!backend?.startsWith("https://")) {
    return null
  }
  return `${backend.replace(/\/+$/, "")}${INVOICE_LINK_PATH}/${invoiceLinkToken(invoiceId)}`
}
