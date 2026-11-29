import type { Metadata } from "next"
import { requestT } from "@/lib/i18n/request"
import { localeMetadata } from "@/lib/seo/locale-metadata"
import { pageTitle } from "@/lib/seo/paging"
import { siteSeo } from "@/lib/store-api/requests"
import { stateFromSearch } from "@/lib/views/listing"
import { allProductsTitle } from "@/lib/views/theme-settings"
import { type Query, ShopScreen, toSearch } from "@/screens/shop"
import { routeTo } from "@qticaret/ui/routes"
import { localeOf } from "@qticaret/ui/lib/locale"

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Query>
}): Promise<Metadata> {
  const t = await requestT()
  const [site, query, title] = await Promise.all([siteSeo(), searchParams, allProductsTitle()])
  const state = stateFromSearch(toSearch(query))
  // Filters (`stok=var` among them), a price range or a sort narrow the list
  const narrowed = state.filters.length > 0 || state.price !== null || state.sort !== null
  // docs/13 §7: a narrowed list's canonical is the clean page; a plain numbered page names itself
  const path =
    state.page > 1 && !narrowed
      ? `${routeTo("shop", localeOf(t))}?sayfa=${String(state.page)}`
      : routeTo("shop", localeOf(t))
  return localeMetadata(
    {
      title: {
        absolute: pageTitle(`${title} | ${site.shop.name}`, state.page, site.shop.name, t),
      },
      description: t("listing.all_products_description", { shop: site.shop.name }),
      alternates: site.canonical_host
        ? { canonical: `https://${site.canonical_host}${path}` }
        : null,
      // docs/13 §7: a narrowed or reordered list is not indexed; its pages are
      robots: !site.indexing ? "noindex,nofollow" : narrowed ? "noindex,follow" : "index,follow",
    },
    "shop"
  )
}

/** `/magaza` (D4): the whole catalogue, with the filters and sorts every listing has. */
export default async function Shop({ searchParams }: { searchParams: Promise<Query> }) {
  return <ShopScreen query={await searchParams} />
}
