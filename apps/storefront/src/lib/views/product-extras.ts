import "server-only"
import type { ProductCardView, QuestionsView, ReviewsView, Translate } from "@qticaret/ui"
import type { StoreProduct } from "@qticaret/types"
import { requestT } from "@/lib/i18n/request"
import { isStoreApiError } from "@/lib/store-api/errors"
import { cardFacts } from "@/lib/store-api/extras"
import {
  listProducts,
  pathsOf,
  priceDisplays,
  productQuestions,
  productReviews,
} from "@/lib/store-api/requests"
import { ratingBars, reviewPhotos, reviewReply, withCardFacts } from "./card-extras"
import { productCards, variantIdsOf } from "./product"
import { productsInOrder } from "./section-data"
import { cardOptions } from "./theme-settings"
import { dateFormat, localeOf } from "@qticaret/ui/lib/locale"
import { ROUTE_DEFAULT_LOCALE } from "@qticaret/ui/routes"

/** Whether the page is in the shop's own language, the one its shoppers write in. */
const inShopLanguage = (t: Translate): boolean => localeOf(t) === ROUTE_DEFAULT_LOCALE

const DATE: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Istanbul",
}

/** A part of the page the backend could not answer is left empty, not the page. */
async function orEmpty<T>(load: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await load()
  } catch (error) {
    if (isStoreApiError(error)) {
      return empty
    }
    throw error
  }
}

export async function reviewsView(productId: string, t: Translate): Promise<ReviewsView> {
  const answer = await orEmpty(() => productReviews(productId), {
    rating: null,
    reviews: [],
    count: 0,
  })
  return {
    average: answer.rating?.average ?? null,
    count: answer.rating?.count ?? answer.count,
    // Shoppers write in Turkish: another language shows the stars, not their words (K22)
    items: (inShopLanguage(t) ? answer.reviews : []).map((review) => {
      const author = review.author_name ?? t("product.anonymous")
      return {
        rating: review.rating,
        title: review.title,
        body: review.body,
        author,
        date: dateFormat(localeOf(t), DATE).format(new Date(review.created_at)),
        verified: review.verified_purchase,
        photos: reviewPhotos(review.photos, author, t),
        reply: reviewReply(review.reply, t),
      }
    }),
    distribution: ratingBars(answer.rating?.distribution, t),
  }
}

export async function questionsView(productId: string, t: Translate): Promise<QuestionsView> {
  const none = { questions: [], count: 0 }
  // Asked and answered in Turkish: none in another language (K22)
  const answer = inShopLanguage(t) ? await orEmpty(() => productQuestions(productId), none) : none
  return {
    count: answer.count,
    items: answer.questions.map((question) => ({
      body: question.body,
      author: question.author_name ?? t("product.anonymous"),
      date: dateFormat(localeOf(t), DATE).format(new Date(question.created_at)),
      answers: question.answers.map((each) => ({
        body: each.body,
        author: each.by_shop
          ? t("product.shop_answer")
          : (each.author_name ?? t("product.anonymous")),
        byShop: each.by_shop,
      })),
    })),
  }
}

/** Up to four other products of the product's first category. */
async function categoryOthers(product: StoreProduct): Promise<StoreProduct[]> {
  const categoryId = product.categories?.[0]?.id
  if (!categoryId) {
    return []
  }
  const { products } = await orEmpty(() => listProducts({ categoryIds: [categoryId], limit: 5 }), {
    products: [],
    count: 0,
  })
  return products.filter((each) => each.id !== product.id).slice(0, 4)
}

/** The most of the shop's own linked products the fixed "similar products" shows (the theme's row). */
export const LINKED_SHOWN = 8

/**
 * The fixed "similar products": the shop's own linked products in its
 * order when it chose some still for sale (S3, at most eight), else up
 * to four other products of the product's first category, as before.
 */
export async function relatedOf(
  product: StoreProduct,
  upsellIds: readonly string[] = []
): Promise<ProductCardView[]> {
  const words = await requestT()
  const linked =
    upsellIds.length > 0
      ? await orEmpty(() => productsInOrder(upsellIds.slice(0, LINKED_SHOWN)), [])
      : []
  const others = linked.length > 0 ? linked : await categoryOthers(product)
  if (others.length === 0) {
    return []
  }
  const [paths, displays, options, facts] = await Promise.all([
    pathsOf(
      "product",
      others.map((each) => each.id)
    ),
    priceDisplays(variantIdsOf(others)),
    cardOptions(),
    cardFacts(others.map((each) => each.id)),
  ])
  return withCardFacts(productCards(others, paths, displays, options), facts, options, words)
}
