import type { MedusaContainer } from "@medusajs/framework/types"
import type { BodySection, LayoutDocument } from "../../lib/storefront/layout"
import { footerBody, isBody, isShowing } from "../../lib/storefront/layout"
import { mainSectionsOf, withMainSections } from "../../lib/storefront/layout-main"
import { fillShopDoc, fillShopText, fillShopTextWhole } from "../../lib/shop/tokens"
import type { MenuLinkInput } from "../../lib/storefront/menus"
import { freeBlocksOf } from "../../lib/storefront/sections/footer-rules"
import { footerRowImages, footerRowLinks } from "../../lib/storefront/sections/footer-rows-print"
import type { ShopInfoValues } from "../../lib/shop/tokens"
import { shownSettings } from "../../lib/storefront/layout-settings"
import { newsletterImages, printedNewsletter } from "../../lib/storefront/sections/newsletter"
import { richTextImages } from "../../lib/storefront/sections/rich-text"
import { createTtlCache } from "../../lib/cache/ttl-cache"
import { withoutTypesOff } from "../../lib/storefront/sections/requires"
import { offKey, sectionTypesOff } from "./layout-flags"
import type { shopInfoValues } from "../shop/info-values"
import { editionKey, layoutEdition } from "./layout-row"
import { publishedDocument } from "./layout-published"
import { legacySettings } from "./layout-shared"
import { defaultLayout } from "./layout-default"
import { headerLinked, imagesOf, linksOf } from "./layout-check"
import { hydrateContext } from "./layout-context"
import { fill, hydrateMarquee, hydrateSection } from "./layout-hydrate"
import { hydrateTopSlider } from "./layout-hydrate-top"
import { topSliderImages } from "../../lib/storefront/sections/top-slider"
import { liveRecords } from "./layout-live"
import type { StoreMenu } from "./menus-read"
import { CATALOG_LOCALE } from "../../lib/seo/locales"
import { layoutPagesComplete, localizedLayout } from "../../lib/storefront/layout-texts-localize"
import type { LayoutPagesComplete } from "../../lib/storefront/layout-texts-localize"
import { publishedLayoutTexts } from "./layout-texts"

/**
 * The addresses of the images shown with their sizes: openings, slides,
 * strips, the picture beside a rich text (not the pictures in its text),
 * a content page's own text's pictures (adr/0073 Ek 2026-11-19 (2) K2,
 * printed with their versions as the page's text was).
 */
export const imageUrls = (section: BodySection): string[] =>
  section.type === "rich_text" && section.variant !== "article"
    ? richTextImages(section)
    : imagesOf(section)

/**
 * The design as the storefront shows it at a moment (adr/0049): only the
 * sections showing then, the shop's details in place, links named and
 * placed as their records are now (a broken one left out), images with
 * their sizes, rich text as the backend's HTML. The home, product and
 * category pages' sections alike; a category page's keep their place.
 * Products, categories, brands, posts and reviews are the storefront's to
 * fetch (prices and stock on every request); a sale or best-seller rail's
 * products are picked here, for the shopper's sales channels (`channels`,
 * the publishable key's; null: any), and named by id. The theme's shared
 * settings come applied (adr/0049 Ek 2026-11-06): the badges' and the colour
 * names' as written here, else as the old storefront fields hold them; the
 * theme's settings as written here, else as the theme section holds them
 * (adr/0063 §3). The menu set is the preview's to show (`draftMenus`):
 * the live menus are the module's, so it is null here. A section whose
 * feature flag is off (adr/0077 §8) is left out, kept in the document.
 */
export async function storeLayout(
  container: MedusaContainer,
  stored: LayoutDocument,
  channels: readonly string[] | null = null,
  now = new Date(),
  off?: ReadonlyMap<string, string>,
  /** The links' language (adr/0089 Ek C5): their paths and names in it. */
  locale: string = CATALOG_LOCALE
) {
  const [legacy, typesOff] = await Promise.all([
    legacySettings(container),
    off ?? sectionTypesOff(container),
  ])
  // A design from before the main sections reads them in, the header's from the theme's
  const doc = withMainSections(stored, shownSettings(stored.settings, legacy).theme.header)
  const showing = <T extends Parameters<typeof isShowing>[0] & { type: string }>(
    group: readonly T[]
  ) => withoutTypesOff(group, typesOff).filter((section) => isShowing(section, now))
  const header = showing(doc.header).filter(
    (section): section is Exclude<typeof section, { type: "header_bar" }> =>
      section.type !== "header_bar"
  )
  const footer = showing(doc.footer).filter(
    (section): section is Exclude<typeof section, { type: "footer_bar" }> =>
      section.type !== "footer_bar"
  )
  const pages = {
    home: showing(doc.home),
    product: showing(doc.product).filter(isBody),
    category: showing(doc.category).filter(isBody),
    // The footer group's rich text, badges and strip, drawn as a page's (adr/0070 §4)
    footer: footer.filter(footerBody),
  }
  const keepLive = await liveRecords(container, [
    ...pages.home,
    ...pages.product,
    ...pages.category,
    ...pages.footer,
  ])
  const home = keepLive(pages.home)
  const product = keepLive(pages.product)
  const category = keepLive(pages.category)
  const footerBodies = keepLive(pages.footer)
  const body: BodySection[] = [...home, ...product, ...category, ...footerBodies]
  // The header's scrolling strip links like a body section (adr/0049 Ek 2026-11-14 §4.1),
  // the header bar's action button too (it always shows)
  const bar = doc.header.filter((section) => section.type === "header_bar")
  // A free rows footer's shown blocks (adr/0070 §2.2): their pictures and those pictures' links
  const blocks = freeBlocksOf(doc.footer).filter((block) => block.visible)
  const links = [
    ...[...body, ...headerLinked({ header: [...header, ...bar] })].flatMap(linksOf),
    ...footerRowLinks(blocks),
  ]
  const urls = [
    ...body.flatMap(imageUrls),
    ...footer.flatMap((section) =>
      section.type === "newsletter" ? newsletterImages(section) : []
    ),
    ...footerRowImages(blocks),
    // The top image slider's pictures with their sizes (owner 2026-11-27)
    ...header.flatMap((section) => (section.type === "top_slider" ? topSliderImages(section) : [])),
  ]
  // The sale and best-seller rails and the price bands are the home page's
  const at = await hydrateContext(container, {
    links,
    urls,
    picked: home,
    channels,
    live: keepLive.live,
    locale,
  })
  const { values } = at
  const resolve = (link: MenuLinkInput) => at.links.get(link) ?? null
  // A footer group section as a page's, once the live filter kept it
  const keptFooter = (id: string) => {
    const kept = footerBodies.find((section) => section.id === id)
    return kept ? hydrateSection(kept, at) : Promise.resolve(null)
  }
  return {
    header: header.map((section) =>
      section.type === "marquee"
        ? hydrateMarquee(section, at)
        : section.type === "top_slider"
          ? hydrateTopSlider(section, at)
          : {
              id: section.id,
              type: section.type,
              variant: section.variant,
              // The light strip's note as the catalog's was: one naming a detail the shop lacks is left out
              lines:
                section.variant === "light"
                  ? section.lines.flatMap((line) => fillShopTextWhole(line, values) ?? [])
                  : section.lines.map((line) => fillShopText(line, values)),
              // How it shows more than one line (docs/tema/bilesen-denetimi (b) 6), as saved
              mode: section.mode,
              interval: section.interval,
              pause_button: section.pause_button,
              hover_pause: section.hover_pause,
              // Where its lines sit and how big it is (adr/0049 Ek 2026-11-15)
              align: section.align,
              size: section.size,
              tone: section.tone,
              // How they turn like a slider (owner 2026-11-27)
              transition: section.transition,
              arrows: section.arrows,
              // Each line's own link, only once the shop gave one (one to a removed record: words)
              ...(section.variant === "graphite" && section.line_links?.some(Boolean)
                ? { line_links: section.line_links.map((link) => (link ? resolve(link) : null)) }
                : {}),
              // The small button beside the lines, only once the shop gave one
              ...(section.link ? { link: resolve(section.link) } : {}),
              // Its parts off only once switched off; "Hesabım" only once on
              ...(section.links === false ? { links: false } : {}),
              ...(section.variant === "graphite" && section.phone === false
                ? { phone: false }
                : {}),
              ...(section.variant === "light" && section.account === true ? { account: true } : {}),
            }
    ),
    home: await Promise.all(home.map((section) => hydrateSection(section, at))),
    // The footer group in its order (adr/0070 §4): the box as a page's (adr/0049 Ek 2026-11-17
    // e-bülten, each new field off its default), the others hydrated as a page's sections
    footer: await Promise.all(
      footer.map((section) =>
        section.type === "newsletter"
          ? Promise.resolve(
              printedNewsletter(
                section,
                (text) => fill(text, values),
                (url, alt) =>
                  at.images.get(url) ?? { url, alt, width: null, height: null, derivatives: null }
              )
            )
          : keptFooter(section.id)
      )
    ).then((shown) => shown.filter((section) => section !== null)),
    product: await Promise.all(product.map((section) => hydrateSection(section, at))),
    category: await Promise.all(
      category.map(async (section) => ({
        ...(await hydrateSection(section, at)),
        placement: section.placement,
      }))
    ),
    main: withShopNote(
      mainSectionsOf(doc, resolve, {
        fill: (text) => fill(text, values),
        doc: (body) => fillShopDoc(body, values),
        // A picture gone from the library since the save: its block is not drawn
        picture: (url) => at.images.get(url) ?? null,
        resolve,
      }),
      values
    ),
    settings: sharedOf(doc, legacy, values),
  }
}

/**
 * The catalog header's strip note with the shop's details in place (adr/0048);
 * a note naming a detail the shop has not given (no free-shipping threshold)
 * is not shown, never as half a sentence.
 */
export function withShopNote<M extends ReturnType<typeof mainSectionsOf>>(
  main: M,
  values: ShopInfoValues
): M {
  const bar = main.header_bar
  if (!("catalog" in bar)) {
    return main
  }
  const note = bar.catalog.strip_note
  const catalog = {
    ...bar.catalog,
    strip_note: note === null ? null : fillShopTextWhole(note, values),
  }
  return { ...main, header_bar: { ...bar, catalog } }
}

/** The shared settings as the storefront draws them: the badges' details in place, the theme applied. */
function sharedOf(
  doc: LayoutDocument,
  legacy: Awaited<ReturnType<typeof legacySettings>>,
  values: Awaited<ReturnType<typeof shopInfoValues>>
) {
  const shown = shownSettings(doc.settings, legacy)
  return {
    trust_badges: shown.trust_badges.map((badge) => ({
      icon: badge.icon,
      title: fillShopText(badge.title, values),
      text: fill(badge.text, values),
    })),
    color_swatches: shown.color_swatches,
    theme: shown.theme,
    menus: null as StoreMenu[] | null,
  }
}

type Shown = Awaited<ReturnType<typeof storeLayout>> & {
  /**
   * Another language's answer only (adr/0089 Ek C5): which pages are whole
   * in it and the parts left out for a missing required text. The default
   * language's answer has no such key, as before.
   */
  translation?: { locale: string; pages: LayoutPagesComplete; incomplete: string[] }
}

// The live design, hydrated once a minute per process at most (security review
// 2026-11-02, L2): the public endpoint's cost is not the visitor's to choose. One
// per publishable key's sales channels (the shop's keys, not the visitor's words)
// and storefront language (a checked one, never the visitor's free text)
const shownCache = createTtlCache<Shown>({ ttlMs: 60_000, maxEntries: 16 })

/**
 * The published design (else the default) as shown now in these sales
 * channels (the rails' picks are theirs); a new publication is seen at once.
 * In another language than the default (`locale`, checked by the caller)
 * the design holds only that language's texts that went live with it: a
 * section without a required one is left out, an optional one missing is
 * left out of its section (docs/24 K10, K22).
 */
export async function publishedLayout(
  container: MedusaContainer,
  channels: readonly string[] | null = null,
  locale: string = CATALOG_LOCALE
): Promise<Shown> {
  // The revision only: the documents are read on a miss (security review 2026-11-19, S2)
  const [edition, off] = await Promise.all([layoutEdition(container), sectionTypesOff(container)])
  const doc = edition?.published ? editionKey(edition) : "default"
  const other = locale !== CATALOG_LOCALE
  // A flag turned on or off is seen at once, as a new publication is (adr/0077 §8)
  const channelKey = channels ? [...new Set(channels)].sort().join(",") : "*"
  const key = [doc, channelKey, offKey(off), ...(other ? [locale] : [])].join("|")
  return shownCache(key, async () => {
    const shown = edition?.published
      ? await publishedDocument(container, edition)
      : await defaultLayout(container)
    if (!other) {
      return storeLayout(container, shown, channels, new Date(), off)
    }
    // Only texts that went live with a publication: the default design has none
    const texts = edition?.published ? await publishedLayoutTexts(container, locale) : {}
    const { document, reports } = localizedLayout(shown, texts)
    return {
      ...(await storeLayout(container, document, channels, new Date(), off, locale)),
      translation: {
        locale,
        pages: layoutPagesComplete(reports),
        incomplete: reports.filter((report) => !report.complete).map((report) => report.key),
      },
    }
  })
}
