import { CONTACT_SERVICES_MAX } from "@qticaret/types"
import type { ContactSection } from "@/features/storefront/api/layout"

/** A quote form's services as the shop types them: one a line, blanks and extras left out. */
export const servicesOf = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .slice(0, CONTACT_SERVICES_MAX)

/** The section without a lead form's settings: a message form, as saved before them. */
export function withoutLead(section: ContactSection): ContactSection {
  const next = { ...section }
  delete next.purpose
  delete next.services
  return next
}
