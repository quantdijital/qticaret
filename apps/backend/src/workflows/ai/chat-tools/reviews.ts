import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { windowOf } from "../../../api/admin/dashboard/overview/read"
import { datasetOf } from "../../../lib/ai/chat/datasets"
import { compared } from "../../../lib/ai/chat/tools/labels"
import {
  INVALID_RANGE,
  RANGE_FIELDS,
  periodOf,
  rangeOfInput,
  readOutput,
} from "../../../lib/ai/chat/tools/types"
import type { ChatTool } from "../../../lib/ai/chat/tools/types"
import { decide } from "../../../lib/staff/permissions"
import { PRODUCT_QA_MODULE } from "../../../modules/product-qa"
import type ProductQaModuleService from "../../../modules/product-qa/service"
import { PRODUCT_REVIEWS_MODULE } from "../../../modules/product-reviews"
import type ProductReviewsModuleService from "../../../modules/product-reviews/service"

/**
 * Product reviews and questions as a chat tool (adr/0093 Ek 2026-12-07):
 * the numbers behind `GET /admin/product-reviews` and, for a role that
 * may read them, `GET /admin/product-questions`. Counts, stars and the
 * shop's product titles: never a review's or a question's words, nor who
 * wrote it.
 */

// Product rating rows read at most (one per reviewed product)
const MAX_RATINGS_READ = 5000
const LOWEST = 10
// A product's average says little under this many reviews
const MIN_REVIEWS_FOR_LOWEST = 2
const LOW_STARS = 2

const RangeInput = z.object(RANGE_FIELDS).strict()

export const reviewsSummaryTool: ChatTool<z.infer<typeof RangeInput>> = {
  id: "reviews_summary",
  kind: "read",
  route: "/admin/product-reviews",
  description: `Product reviews and questions: new reviews in a period against the period before, reviews awaiting moderation now, the shop's average stars and how approved reviews spread over 1–5 stars, approved low reviews (≤${String(LOW_STARS)} stars) without the shop's reply, the lowest-rated products (at least ${String(MIN_REVIEWS_FOR_LOWEST)} reviews), and questions awaiting moderation or an answer. Numbers and product titles only: no review text, no reviewer.`,
  input: RangeInput,
  run: async (context, input) => {
    const range = rangeOfInput(input)
    if (range === null) {
      return INVALID_RANGE
    }
    const window = windowOf(range)
    const reviews = context.scope.resolve<ProductReviewsModuleService>(PRODUCT_REVIEWS_MODULE)
    const counted = async (filters: Record<string, unknown>) =>
      (await reviews.listAndCountProductReviews(filters, { select: ["id"], take: 1 }))[1]
    const questionsAllowed = decide(context.role, "GET", "/admin/product-questions").allowed
    const qa = context.scope.resolve<ProductQaModuleService>(PRODUCT_QA_MODULE)
    const questionCount = async (filters: Record<string, unknown>) =>
      (await qa.listAndCountProductQuestions(filters, { select: ["id"], take: 1 }))[1]
    const [current, previous, pending, lowUnanswered, stars, ratings, questions] =
      await Promise.all([
        counted({ created_at: { $gte: window.from, $lt: window.to } }),
        counted({ created_at: { $gte: window.previousFrom, $lt: window.previousTo } }),
        counted({ status: "pending" }),
        counted({ status: "approved", reply: null, rating: { $lte: LOW_STARS } }),
        reviews.approvedRatingCounts(),
        reviews.listProductRatings(
          { review_count: { $gte: MIN_REVIEWS_FOR_LOWEST } },
          { select: ["product_id", "review_count", "rating_total"], take: MAX_RATINGS_READ }
        ),
        questionsAllowed
          ? Promise.all([
              questionCount({ status: "pending" }),
              questionCount({ status: "approved", author_kind: "customer", answer_count: 0 }),
            ])
          : Promise.resolve(null),
      ])
    const spread = [1, 2, 3, 4, 5].map((rating) => ({
      rating,
      count: stars.filter((row) => row.rating === rating).reduce((sum, row) => sum + row.count, 0),
    }))
    const approved = spread.reduce((sum, row) => sum + row.count, 0)
    const average = approved
      ? Math.round((spread.reduce((sum, row) => sum + row.rating * row.count, 0) / approved) * 10) /
        10
      : null
    const lowest = ratings
      .map((row) => ({
        product_id: row.product_id,
        reviews: row.review_count,
        average: Math.round((row.rating_total / row.review_count) * 10) / 10,
      }))
      .sort((a, b) => a.average - b.average || b.reviews - a.reviews)
      .slice(0, LOWEST)
    const { data } = lowest.length
      ? await context.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product",
          fields: ["id", "title"],
          filters: { id: lowest.map((row) => row.product_id) },
        })
      : { data: [] }
    const titles = new Map(
      (data as { id: string; title: string }[]).map((row) => [row.id, row.title])
    )
    const { locale } = context
    return readOutput(
      context,
      {
        period: periodOf(window),
        new_reviews: compared({ current, previous }),
        as_of_now: {
          reviews_awaiting_moderation: pending,
          approved_reviews: approved,
          average_stars: average,
          low_reviews_without_reply: lowUnanswered,
          ...(questions === null
            ? {}
            : {
                questions_awaiting_moderation: questions[0],
                questions_without_answer: questions[1],
              }),
        },
      },
      [
        datasetOf(
          locale,
          {
            name: "star_spread",
            about: "Approved reviews by number of stars.",
            columns: [
              { key: "rating", tr: "Yıldız", en: "Stars", format: "number" },
              { key: "count", tr: "Yorum", en: "Reviews", format: "number" },
            ],
          },
          spread
        ),
        datasetOf(
          locale,
          {
            name: "lowest_rated_products",
            about: `The products with the lowest average stars (at least ${String(MIN_REVIEWS_FOR_LOWEST)} approved reviews).`,
            columns: [
              {
                key: "product",
                tr: "Ürün",
                en: "Product",
                format: "text",
                from: (row) => titles.get(String(row["product_id"])),
              },
              { key: "average", tr: "Ortalama", en: "Average", format: "number" },
              { key: "reviews", tr: "Yorum", en: "Reviews", format: "number" },
            ],
          },
          lowest.filter((row) => titles.has(row.product_id))
        ),
      ]
    )
  },
}
