import type { JsonLd, Resolution, SeoPayload } from "@qticaret/types"

/**
 * The backend's Turkish `seo` answers for the sample pages of the TR SEO
 * snapshot (docs/24 K23), shaped as `lib/seo/resolve.ts` writes them for a
 * shop whose canonical host is set. Hand-written: the snapshot pins what
 * the storefront prints from them; the live `pnpm seo:smoke --save` pins
 * the backend's own output.
 */

export const HOST = "magaza.example"
const SHOP = "Demo Mağaza"
const url = (path: string) => `https://${HOST}${path}`

function seoOf(
  path: string,
  title: string,
  description: string,
  type: SeoPayload["openGraph"]["type"],
  jsonLd: JsonLd[],
  image: string | null = null
): SeoPayload {
  return {
    title: `${title} | ${SHOP}`,
    description,
    canonical: url(path),
    robots: "index,follow",
    openGraph: {
      title: `${title} | ${SHOP}`,
      description,
      image,
      imageAlt: image ? title : null,
      type,
      url: url(path),
      siteName: SHOP,
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title: `${title} | ${SHOP}`,
      description,
      image,
    },
    breadcrumbs: [],
    jsonLd,
    hreflang: [],
  }
}

const breadcrumbs = (...trail: [string, string][]): JsonLd => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: trail.map(([name, path], index) => ({
    "@type": "ListItem",
    position: index + 1,
    name,
    item: url(path),
  })),
})

export const HOME_SEO: SeoPayload = seoOf(
  "/",
  "El Yapımı Keten Giyim",
  "El yapımı keten giyim.",
  "website",
  [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: SHOP,
      url: url("/"),
      inLanguage: "tr",
    },
    { "@context": "https://schema.org", "@type": "Organization", name: SHOP, url: url("/") },
  ]
)

const PRODUCT_SEO = seoOf(
  "/urun/keten-gomlek",
  "Keten Gömlek",
  "Yüzde yüz keten, el dikişi. 1.250,00 TL'den başlayan fiyatlarla.",
  "product",
  [
    {
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Keten Gömlek",
      url: url("/urun/keten-gomlek"),
      offers: {
        "@type": "AggregateOffer",
        lowPrice: "1250.00",
        highPrice: "1450.00",
        priceCurrency: "TRY",
        offerCount: 2,
        availability: "https://schema.org/InStock",
      },
    },
    breadcrumbs(["Ana sayfa", "/"], ["Gömlekler", "/kategori/gomlekler"]),
  ],
  url("/static/keten-gomlek-og.jpg")
)

const CATEGORY_SEO = seoOf(
  "/kategori/gomlekler",
  "Gömlekler Modelleri ve Fiyatları",
  "Demo Mağaza mağazasında Gömlekler kategorisindeki ürünler.",
  "website",
  [
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: "Gömlekler",
      url: url("/kategori/gomlekler"),
      mainEntity: { "@type": "ItemList", numberOfItems: 24, itemListElement: [] },
    },
    breadcrumbs(["Ana sayfa", "/"], ["Gömlekler", "/kategori/gomlekler"]),
  ]
)

const POST_SEO = seoOf(
  "/blog/keten-bakimi",
  "Keten Nasıl Yıkanır?",
  "Keteni çekmeden yıkamanın yolları.",
  "article",
  [
    {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: "Keten Nasıl Yıkanır?",
      inLanguage: "tr",
      mainEntityOfPage: url("/blog/keten-bakimi"),
    },
  ]
)

const ARCHIVE_SEO = seoOf("/blog/kategori/rehber", "Rehber", "Rehber yazıları.", "website", [])

/** What resolve answers for each sample path (its query included, as the proxy asks). */
export const RESOLVED: Record<string, Resolution> = {
  "/urun/keten-gomlek": {
    type: "entity",
    path: "/urun/keten-gomlek",
    entity_type: "product",
    entity_id: "prod_1",
    seo: PRODUCT_SEO,
  },
  "/kategori/gomlekler": {
    type: "entity",
    path: "/kategori/gomlekler",
    entity_type: "product_category",
    entity_id: "pcat_1",
    seo: CATEGORY_SEO,
    listing: { filters: {}, price: null, sort: null, page: 1, page_size: 24 },
  },
  // A listing's later page: resolve sends its number and its own canonical
  "/kategori/gomlekler?sayfa=2": {
    type: "entity",
    path: "/kategori/gomlekler",
    entity_type: "product_category",
    entity_id: "pcat_1",
    seo: {
      ...CATEGORY_SEO,
      canonical: url("/kategori/gomlekler?sayfa=2"),
      openGraph: { ...CATEGORY_SEO.openGraph, url: url("/kategori/gomlekler?sayfa=2") },
    },
    listing: { filters: {}, price: null, sort: null, page: 2, page_size: 24 },
  },
  "/blog/keten-bakimi": {
    type: "entity",
    path: "/blog/keten-bakimi",
    entity_type: "post",
    entity_id: "post_1",
    seo: POST_SEO,
  },
  // A blog archive's later page: the storefront names the page from the address
  "/blog/kategori/rehber?sayfa=2": {
    type: "entity",
    path: "/blog/kategori/rehber",
    entity_type: "post_category",
    entity_id: "pcat_blog_1",
    seo: ARCHIVE_SEO,
  },
}
