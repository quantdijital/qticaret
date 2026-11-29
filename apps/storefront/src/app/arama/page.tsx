import type { Metadata } from "next"
import { requestT } from "@/lib/i18n/request"
import { robotsOnly } from "@/lib/seo/metadata"
import { SearchScreen } from "@/screens/search"
import type { Query } from "@/screens/shop"

// docs/13 §7: search results are noindex,follow (backend `system_pages`)
export async function generateMetadata(): Promise<Metadata> {
  const t = await requestT()
  return robotsOnly("noindex,follow", t("search.title"))
}

/** `/arama?q=` (adr/0046 ek 2026-11-03): the site search as a listing. */
export default async function SearchPage({ searchParams }: { searchParams: Promise<Query> }) {
  return <SearchScreen query={await searchParams} />
}
