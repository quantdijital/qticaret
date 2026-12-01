import type { MedusaContainer } from "@medusajs/framework/types"
import { createTtlCache } from "../../lib/cache/ttl-cache"
import { CATALOG_LOCALE, STOREFRONT_LOCALES } from "../../lib/seo/locales"
import type { LayoutDocument } from "../../lib/storefront/layout"
import { localizedLayout } from "../../lib/storefront/layout-texts-localize"
import { fillShopText } from "../../lib/shop/tokens"
import type { ShopInfoValues } from "../../lib/shop/tokens"
import { shopInfoValues } from "../shop/info-values"
import { publishedRead } from "../storefront/layout-published"
import { editionKey, layoutEdition } from "../storefront/layout-row"
import { publishedLayoutTexts } from "../storefront/layout-texts"

/**
 * Which lead forms the published design shows (security review
 * 2026-12-01, D1/D2): a demo form, a quote form, and the services a quote
 * form offers to pick from, as the storefront prints them (the shop's
 * details in place, in every storefront language). `services` null: some
 * quote form takes the service typed freely (it has no list).
 */
export interface LeadForms {
  demo: boolean
  quote: boolean
  services: ReadonlySet<string> | null
}

export const NO_LEAD_FORMS: LeadForms = { demo: false, quote: false, services: null }

/** A service as compared: one line, its letters composed alike. */
export const serviceKey = (value: string): string =>
  value.normalize("NFC").replace(/\s+/g, " ").trim()

/** The lead forms in a design's languages (the default one first); a hidden or formless section none. */
export function leadFormsIn(
  documents: readonly LayoutDocument[],
  values: ShopInfoValues
): LeadForms {
  let demo = false
  let quote = false
  let free = false
  const services = new Set<string>()
  for (const document of documents) {
    for (const page of document.pages) {
      for (const section of page.sections) {
        if (section.type !== "contact") {
          continue
        }
        const contact = section
        if (!contact.visible || contact.form === "off") {
          continue
        }
        if (contact.purpose === "demo") {
          demo = true
        } else if (contact.purpose === "quote") {
          quote = true
          const listed = contact.services ?? []
          if (listed.length === 0) {
            free = true
          }
          for (const service of listed) {
            services.add(serviceKey(fillShopText(service, values)))
          }
        }
      }
    }
  }
  return { demo, quote, services: quote && !free ? services : null }
}

/**
 * Why a lead is refused by the published design, or null: no form of its
 * subject is shown, or a quote names a service its forms do not offer.
 */
export function leadRefusal(
  forms: LeadForms,
  subject: "demo" | "quote",
  service: string | null
): string | null {
  if (!forms[subject]) {
    return "contact_messages.lead_form_unknown"
  }
  if (subject === "quote" && service !== null && forms.services) {
    return forms.services.has(serviceKey(service)) ? null : "contact_messages.service_unknown"
  }
  return null
}

// Read once a minute per revision at most, as the public layout reads are (security
// review 2026-11-02, L2): a lead's check costs the revision's lookup, nothing more
const formsCache = createTtlCache<LeadForms>({ ttlMs: 60_000, maxEntries: 2 })

/** The published design's lead forms (`leadFormsIn`); none before a design is published. */
export async function publishedLeadForms(container: MedusaContainer): Promise<LeadForms> {
  const edition = await layoutEdition(container)
  if (!edition?.published) {
    // The default design lays out no page, so no contact section
    return NO_LEAD_FORMS
  }
  return formsCache(editionKey(edition), async () => {
    const [{ document }, values, ...texts] = await Promise.all([
      publishedRead(container, edition),
      shopInfoValues(container),
      ...STOREFRONT_LOCALES.filter((locale) => locale !== CATALOG_LOCALE).map((locale) =>
        publishedLayoutTexts(container, locale)
      ),
    ])
    const others = texts.map((each) => localizedLayout(document, each).document)
    return leadFormsIn([document, ...others], values)
  })
}
