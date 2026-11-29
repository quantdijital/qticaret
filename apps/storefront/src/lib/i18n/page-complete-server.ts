import "server-only"
import type { RouteLocale } from "@qticaret/ui/routes"
import { storefrontLayout } from "@/lib/store-api/requests"
import { isLayoutPageComplete } from "./page-complete"
import type { DesignPage } from "./page-complete"

export type { DesignPage } from "./page-complete"

/**
 * `isPageComplete(locale, page)` (adr/0089 Ek C5): whether the published
 * design of `page` is whole in `locale`, read as the page itself reads it
 * (the same cached request). The C8 index gate calls it.
 */
export async function isPageComplete(locale: RouteLocale, page: DesignPage): Promise<boolean> {
  return isLayoutPageComplete(await storefrontLayout(locale), locale, page)
}
