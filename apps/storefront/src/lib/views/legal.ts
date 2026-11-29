import "server-only"
import { cache } from "react"
import type { LegalIdentity } from "@qticaret/types"
import type { Translate } from "@qticaret/ui"
import { storePublicFind } from "@/lib/store-api/server"
import type { RouteLocale } from "@qticaret/ui/routes"
import { ROUTE_DEFAULT_LOCALE } from "@qticaret/ui/routes"
import { requestLocale } from "@/lib/i18n/request"
import { LEGAL_PAGES, legalPath } from "./legal-pages"
import type { LegalKind, LegalSlug } from "./legal-pages"

/**
 * The shop's legal texts as pages of their own (F13.1, D10): one address
 * per kind under `/yasal`, the text as the backend renders it with the
 * shop's details filled in. A kind the shop has not published is a 404.
 * Another language's page (`/en/policies/...`, docs/24 E1) shows the
 * approved text in that language, never the Turkish one in its place.
 */
export {
  LEGAL_PAGES,
  legalAlternates,
  isLegalKind,
  isLegalSlug,
  legalPageOf,
  legalPath,
  legalSlugOf,
} from "./legal-pages"
export type { LegalKind, LegalSlug } from "./legal-pages"

export interface LegalDocument {
  kind: string
  version: number
  title: string
  html: string
  published_at: string | null
  /** Another language's text (docs/24 E1): its language and the Turkish text it translates. */
  locale?: string
  source?: { locale: string; title: string }
}

/**
 * A kind's published text in a language (Turkish unless named): the
 * approved translation for another; null when there is none. A 404 is
 * kept a minute as null like a text (`storePublicFind`).
 */
export const legalDocument = cache(
  async (
    kind: string,
    locale: RouteLocale = ROUTE_DEFAULT_LOCALE
  ): Promise<LegalDocument | null> => {
    const answer = await storePublicFind<{ document: LegalDocument }>(
      `/store/legal/${encodeURIComponent(kind)}`,
      locale === ROUTE_DEFAULT_LOCALE ? undefined : { locale }
    )
    return answer?.document ?? null
  }
)

const FOOTER_ORDER: LegalSlug[] = [
  "mesafeli-satis-sozlesmesi",
  "on-bilgilendirme-formu",
  "iade-politikasi",
  "kargo-politikasi",
  "kvkk-aydinlatma-metni",
  "cerez-politikasi",
  "uyelik-sozlesmesi",
]

/**
 * The published legal texts as footer links, in the order a shopper looks
 * for them. In another language each kind's own text there; one not yet
 * translated links its Turkish page, the binding text (docs/24 E1).
 */
export async function publishedLegalLinks(): Promise<{ label: string; path: string }[]> {
  const locale = await requestLocale()
  const kinds: LegalKind[] = FOOTER_ORDER.map((slug) => LEGAL_PAGES[slug])
  const found = await Promise.all(
    kinds.map(async (kind) => {
      const own = locale === ROUTE_DEFAULT_LOCALE ? null : await legalDocument(kind, locale)
      if (own) {
        return { label: own.title, path: legalPath(kind, locale) }
      }
      const turkish = await legalDocument(kind)
      return turkish ? { label: turkish.title, path: legalPath(kind, ROUTE_DEFAULT_LOCALE) } : null
    })
  )
  return found.filter((link): link is { label: string; path: string } => link !== null)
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
