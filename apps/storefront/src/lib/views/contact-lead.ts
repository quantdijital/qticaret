import type { StoreContactSection } from "@qticaret/types"
import { contactPurposeOf } from "@qticaret/types/section-pages"
import type { LeadFormView, Translate } from "@qticaret/ui"

/** A lead's orders a month, in bands; the backend's list (`LEAD_MONTHLY_ORDERS`). */
export const LEAD_MONTHLY_ORDERS = ["0-100", "100-1000", "1000-10000", "10000+"] as const

/** The platform a lead sells on now; the backend's list (`LEAD_PLATFORMS`). */
export const LEAD_PLATFORMS = [
  "none",
  "ikas",
  "ticimax",
  "ideasoft",
  "tsoft",
  "shopify",
  "woocommerce",
  "other",
] as const

/**
 * The contact section's lead form (2026-12-01): what it asks for when its
 * purpose is a demo or a quote; none for a plain contact form (or a
 * purpose off the list), so that form reads as it always did.
 */
export function leadFormOf(
  section: Pick<StoreContactSection, "purpose" | "services">,
  t: Translate
): LeadFormView | undefined {
  const purpose = contactPurposeOf(section.purpose)
  if (purpose === "contact") {
    return undefined
  }
  return {
    purpose,
    monthlyOrders: LEAD_MONTHLY_ORDERS.map((value) => ({
      value,
      label: t(`contact.lead.orders.${value}`),
    })),
    platforms: LEAD_PLATFORMS.map((value) => ({
      value,
      label: t(`contact.lead.platforms.${value}`),
    })),
    services: purpose === "quote" ? (section.services ?? []).filter(Boolean) : [],
  }
}
