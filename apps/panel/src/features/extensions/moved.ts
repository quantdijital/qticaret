import { redirect } from "@tanstack/react-router"
import { EXTENSIONS } from "./registry"
import type { ExtensionCategory } from "./registry"

/**
 * The settings screens that moved into Eklentiler (2026-12-12) and the
 * entry each old tab (`?part=`) became; a tab with no entry of its own
 * opens the category's list.
 */
export const MOVED_PARTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  payments: {
    installments: "installments",
    "payment-links": "payment_links",
    international: "international",
  },
  marketing: {
    feeds: "product_feeds",
    automations: "automations",
    carts: "abandoned_cart",
    bulk: "bulk_messages",
    measure: "automations",
  },
  einvoice: { program: "birfatura", accounting: "accounting_package" },
}

/** Ayarlar > Yapay zekâ's tabs (`?part=`) and the entry each became; the rest opens the assistant's. */
export const AI_MOVED_PARTS: Readonly<Record<string, string>> = {
  services: "ai_assistant",
  writing: "ai_writing",
  usage: "ai_credits",
}

/** The entry's Kurulum for a known id, else the category's list: a redirect for the route to throw. */
export function movedTo(id: string | undefined, category: ExtensionCategory) {
  return id && EXTENSIONS.some((entry) => entry.id === id)
    ? redirect({ to: "/extensions/$id", params: { id }, search: { part: "setup" } })
    : redirect({ to: "/extensions", search: { category } })
}

/** An old settings page's tab: its entry, or the category's list. */
export const movedPart = (
  page: keyof typeof MOVED_PARTS,
  part: string | undefined,
  category: ExtensionCategory
) => movedTo(part ? MOVED_PARTS[page]?.[part] : undefined, category)
