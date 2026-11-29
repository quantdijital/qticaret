import "server-only"
import { notFound } from "next/navigation"
import type { Resolution } from "@qticaret/types"
import type { CategoryCardView, ImageView } from "@qticaret/ui"
import { localeOf } from "@qticaret/ui/lib/locale"
import { ROUTE_DEFAULT_LOCALE } from "@qticaret/ui/routes"
import { requestT } from "@/lib/i18n/request"
import { allCategories, brandById, collectionById, landingById } from "@/lib/store-api/requests"
import { categoryDescription, collectionDetails } from "@/lib/store-api/extras"
import { subcategoryTiles } from "@/lib/views/category-tiles"
import { collectionsOn } from "@/lib/views/collections-on"
import { imageView } from "@/lib/views/image"
import type { ListingTextSource } from "@/lib/views/listing-text"
import { paragraphsOf } from "@/lib/views/text"

type Entity = Extract<Resolution, { type: "entity" }>

export interface Heading {
  title: string
  /** The intro under the title: a landing page's only (adr/0075 §5 leaves it there). */
  description: string[]
  /** A category's, brand's or collection's own text, drawn at the foot of the first page (adr/0075). */
  text?: ListingTextSource
  subcategories: CategoryCardView[]
  /** The listing's own picture (a collection's). */
  image?: ImageView | null
}

/**
 * The listing's own name, words and subcategories. A category's formatted
 * text is one more read, asked beside the tree and only for the first page
 * (`first`), where its text is drawn (adr/0075 §5).
 */
export async function headingOf(page: Entity, first: boolean): Promise<Heading> {
  const t = await requestT()
  switch (page.entity_type) {
    case "product_category": {
      const [categories, html] = await Promise.all([
        allCategories(),
        first ? categoryDescription(page.entity_id) : null,
      ])
      const category = categories.find((each) => each.id === page.entity_id)
      return {
        title: category?.name ?? "",
        description: [],
        text: { html, plain: category?.description },
        // Each with its picture: the shop's own, else its newest product's photo (adr/0046 Ek 2026-11-05)
        subcategories: await subcategoryTiles(categories, page.entity_id),
      }
    }
    case "brand": {
      const { brand } = await brandById(page.entity_id)
      return {
        title: brand.name,
        description: [],
        text: { html: brand.description_html, plain: brand.description },
        subcategories: [],
      }
    }
    case "landing": {
      const { landing } = await landingById(page.entity_id)
      return { title: landing.title, description: paragraphsOf(landing.html), subcategories: [] }
    }
    case "product_collection": {
      // Collections off: no page, even from a resolve answer cached across the change
      if (!(await collectionsOn())) {
        notFound()
      }
      // Its intro and picture are the shop's own (Ürünler > Koleksiyonlar)
      const [{ collection }, details] = await Promise.all([
        collectionById(page.entity_id),
        collectionDetails(page.entity_id),
      ])
      // Its own text and picture's alt are Turkish until their language rows (C4 part 2, K22):
      // another language shows its title alone (the index gate keeps a described one closed)
      const own = localeOf(t) === ROUTE_DEFAULT_LOCALE
      return {
        title: collection.title,
        description: [],
        ...(own ? { text: { html: details.description_html, plain: details.description } } : {}),
        subcategories: [],
        image: details.image
          ? imageView(own ? details.image : { ...details.image, alt: null }, collection.title)
          : null,
      }
    }
    case "sale":
      // Its name is the backend's (the page's last crumb), as its title is
      return {
        title: page.seo?.breadcrumbs.at(-1)?.name ?? t("sale.title"),
        description: [],
        subcategories: [],
      }
    case "product":
    case "page":
    case "post":
    case "post_category":
    case "post_tag":
    case "post_author":
      throw new Error(`${page.entity_type} is not a listing`)
  }
}
