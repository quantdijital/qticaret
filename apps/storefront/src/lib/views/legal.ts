import "server-only"
import { cache } from "react"
import type { LegalIdentity } from "@qticaret/types"
import type { Translate } from "@qticaret/ui"
import { storePublicFind } from "@/lib/store-api/server"
import type { RouteLocale } from "@qticaret/ui/routes"
import { ROUTE_DEFAULT_LOCALE, routeTo } from "@qticaret/ui/routes"
import { requestLocale } from "@/lib/i18n/request"

/**
 * The shop's legal texts as pages of their own (F13.1, D10): one address
 * per kind under `/yasal`, the text as the backend renders it with the
 * shop's details filled in. A kind the shop has not published is a 404.
 */
export const LEGAL_PAGES = {
  "mesafeli-satis-sozlesmesi": "distance_sales",
  "on-bilgilendirme-formu": "pre_information",
  "kvkk-aydinlatma-metni": "privacy_notice",
  "cerez-politikasi": "cookie_policy",
  "iade-politikasi": "return_policy",
  "kargo-politikasi": "shipping_policy",
  "uyelik-sozlesmesi": "membership",
} as const

export type LegalSlug = keyof typeof LEGAL_PAGES

export const isLegalSlug = (value: string): value is LegalSlug => value in LEGAL_PAGES

export type LegalKind = (typeof LEGAL_PAGES)[LegalSlug]

export const isLegalKind = (value: string): value is LegalKind =>
  (Object.values(LEGAL_PAGES) as string[]).includes(value)

export const legalPath = (
  kind: (typeof LEGAL_PAGES)[LegalSlug],
  locale: RouteLocale = ROUTE_DEFAULT_LOCALE
): string => {
  const slug = Object.entries(LEGAL_PAGES).find(([, each]) => each === kind)?.[0] ?? ""
  return routeTo("legalPage", locale, { slug })
}

export interface LegalDocument {
  kind: string
  version: number
  title: string
  html: string
  published_at: string | null
}

/** A kind the shop has not published answers 404: kept a minute as null like a text (`storePublicFind`). */
export const legalDocument = cache(async (kind: string): Promise<LegalDocument | null> => {
  const answer = await storePublicFind<{ document: LegalDocument }>(
    `/store/legal/${encodeURIComponent(kind)}`
  )
  return answer?.document ?? null
})

/** The published legal texts as footer links, in the order a shopper looks for them. */
export async function publishedLegalLinks(): Promise<{ label: string; path: string }[]> {
  const locale = await requestLocale()
  const order: LegalSlug[] = [
    "mesafeli-satis-sozlesmesi",
    "on-bilgilendirme-formu",
    "iade-politikasi",
    "kargo-politikasi",
    "kvkk-aydinlatma-metni",
    "cerez-politikasi",
    "uyelik-sozlesmesi",
  ]
  const found = await Promise.all(order.map((slug) => legalDocument(LEGAL_PAGES[slug])))
  return order.flatMap((slug, index) => {
    const document = found[index]
    return document ? [{ label: document.title, path: routeTo("legalPage", locale, { slug }) }] : []
  })
}

/** The licence line its trade asks the shop to show (adr/0076 §12), as it names it; null: none. */
export function documentLineOf(identity: LegalIdentity, t: Translate): string | null {
  const document = identity.document
  if (!document) {
    return null
  }
  return document.holder
    ? t("footer.document_holder", {
        name: document.name,
        number: document.number,
        holder: document.holder,
      })
    : t("footer.document", { name: document.name, number: document.number })
}

/**
 * The shop's identity lines the e-commerce law asks for, those it filled
 * in; then its licence line, when it has one (none: the lines as before).
 */
export function identityLinesOf(identity: LegalIdentity, t: Translate): string[] {
  return [
    identity.mersis ? t("footer.mersis", { value: identity.mersis }) : null,
    identity.tax_office && identity.tax_number
      ? t("footer.tax", { office: identity.tax_office, number: identity.tax_number })
      : null,
    identity.kep ? t("footer.kep", { value: identity.kep }) : null,
    identity.etbis ? t("footer.etbis", { value: identity.etbis }) : null,
    documentLineOf(identity, t),
  ].filter((line): line is string => line !== null)
}
