import type { LegalIdentity } from "@qticaret/types"
import type {
  IdentityRowView,
  InstallmentRatesView,
  PostMetaView,
  SocialLinkView,
  Translate,
} from "@qticaret/ui"
import { dateFormat, localeOf, numberFormat } from "@qticaret/ui/lib/locale"

/**
 * The content pages' extras in words (adr/0046 Ek 2026-11-05, içerik
 * sayfaları): a post's facts, its share links, the shop's imprint, the
 * card families' installment rates. Pure: the screen fetches, these shape.
 */

const DATE: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Istanbul",
}

/**
 * A post's date, reading time and author, as its page says them: the
 * chosen author by name, linked to their page (adr/0060); else the name
 * written before authors were kept, unlinked.
 */
export function postMeta(
  entry: {
    published_at: string | null
    reading_minutes: number
    author_name: string | null
    author?: { name: string; path: string } | null
  },
  t: Translate
): PostMetaView {
  const chosen = entry.author?.name.trim() ?? ""
  const written = entry.author_name?.trim() ?? ""
  const name = chosen !== "" ? chosen : written !== "" ? written : null
  return {
    date: entry.published_at
      ? dateFormat(localeOf(t), DATE).format(new Date(entry.published_at))
      : null,
    dateTime: entry.published_at,
    reading: t("blog.reading", { minutes: entry.reading_minutes }),
    author: name,
    authorPath: entry.author && name ? entry.author.path : null,
  }
}

/**
 * The networks' own share addresses for a page: nothing of the reader's
 * goes with them, only the page's address and title. None without the
 * page's canonical address (a shop not yet on its domain).
 */
export function shareLinks(url: string | null, title: string, t: Translate): SocialLinkView[] {
  if (!url) {
    return []
  }
  const page = encodeURIComponent(url)
  const words = encodeURIComponent(title)
  return [
    { label: "WhatsApp", href: `https://wa.me/?text=${words}%20${page}` },
    { label: "X", href: `https://x.com/intent/post?url=${page}&text=${words}` },
    { label: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${page}` },
    { label: t("blog.share_email"), href: `mailto:?subject=${words}&body=${page}` },
  ]
}

/** The ids of the products a text's product cards name (adr/0019: `data-product-id`), in order, once each. */
export function cardProductIds(html: string): string[] {
  const ids = [...html.matchAll(/data-product-id="([^"]+)"/g)].flatMap((match) =>
    match[1] ? [match[1]] : []
  )
  return [...new Set(ids)]
}

/**
 * The shop's imprint (künye) for its contact page: the registered title,
 * address and numbers the e-commerce law asks a shop to show, those it
 * filled in, each on its own line; the MERSİS number, the tax number and
 * the KEP address with what a copy button puts on the clipboard.
 */
export function identityRows(identity: LegalIdentity, t: Translate): IdentityRowView[] {
  const copy = (key: string, value: string | null) =>
    value?.trim() ? { value: value.trim(), label: t(key) } : undefined
  const tax =
    identity.tax_office && identity.tax_number
      ? `${identity.tax_office} / ${identity.tax_number}`
      : null
  const rows: [string, string | null, IdentityRowView["copy"]?][] = [
    ["content.identity_title", identity.company_title],
    ["content.identity_address", identity.address],
    [
      "content.identity_mersis",
      identity.mersis,
      copy("content.identity_copy_mersis", identity.mersis),
    ],
    ["content.identity_tax", tax, copy("content.identity_copy_tax", identity.tax_number)],
    ["content.identity_kep", identity.kep, copy("content.identity_copy_kep", identity.kep)],
    ["content.identity_etbis", identity.etbis],
  ]
  // adr/0076 §12: the licence its trade asks it to show, under the name the shop gave it
  const document = identity.document
  const licence: IdentityRowView[] = document
    ? [
        {
          label: document.name,
          value: document.holder ? `${document.number} (${document.holder})` : document.number,
        },
      ]
    : []
  return [
    ...rows.flatMap(([key, value, copied]) =>
      value?.trim()
        ? [copied ? { label: t(key), value, copy: copied } : { label: t(key), value }]
        : []
    ),
    ...licence,
  ]
}

/** How a card family is written on its own cards; an unknown one as the provider names it. */
const FAMILIES: Record<string, string> = {
  advantage: "Advantage",
  axess: "Axess",
  bankkart: "Bankkart",
  bonus: "Bonus",
  cardfinans: "CardFinans",
  combo: "Combo",
  maximum: "Maximum",
  paraf: "Paraf",
  saglamkart: "Sağlam Kart",
  world: "World",
}

export const familyName = (family: string): string => FAMILIES[family.toLowerCase()] ?? family

const PERCENT: Intl.NumberFormatOptions = {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}

/**
 * The card families' installment rates from the provider's table: the
 * one-payment row left out, each surcharge as "%3,49", none as its words.
 * The amounts in the table were for one example and are not shown.
 */
export function installmentRates(
  families: readonly { family: string; options: readonly { count: number; rate: number }[] }[],
  t: Translate
): InstallmentRatesView[] {
  return families.flatMap((family) => {
    const options = family.options
      .filter((option) => option.count >= 2)
      .map((option) => ({
        count: option.count,
        free: option.rate <= 0,
        rate:
          option.rate <= 0
            ? t("content.rate_free")
            : t("content.rate", { rate: numberFormat(localeOf(t), PERCENT).format(option.rate) }),
      }))
    return options.length > 0 ? [{ family: familyName(family.family), options }] : []
  })
}
