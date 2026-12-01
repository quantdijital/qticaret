/**
 * The reviews carousel's picture of the product each review is about
 * (adr/0077 §10 Ek): `none` (today's card: the customer's photo when
 * there is one, the product's name as a link), `thumb` (a small square
 * picture of the product beside its name at the card's foot), `cover`
 * (a short picture across the card's top: the customer's photo, else the
 * product's, its name on it) or `compact` (the card no taller than today's: a
 * short picture across its top, the name and one star with the score under,
 * the quote under). A product with no picture draws as `none`.
 *
 * Mirrors the backend's `sections/reviews.ts`; a unit test keeps them equal.
 */

export const REVIEWS_PRODUCT_IMAGES = ["none", "thumb", "cover", "compact"] as const
export type ReviewsProductImage = (typeof REVIEWS_PRODUCT_IMAGES)[number]

/** Absent (a carousel saved before it) or unknown (a newer backend's): `none`, today's card. */
export const REVIEWS_PRODUCT_IMAGE_DEFAULT: ReviewsProductImage = "none"

/** The step as the contract knows it, read forgivingly. */
export function reviewsProductImageOf(value: unknown): ReviewsProductImage {
  return REVIEWS_PRODUCT_IMAGES.find((step) => step === value) ?? REVIEWS_PRODUCT_IMAGE_DEFAULT
}

/**
 * The grid's own steps (owner 2026-12-01, as the reviews page's cards):
 * `none` (today's card, the product's name as a link) or `thumb` (the
 * product's small square picture and its name at the card's foot, under
 * the author, the foot held at the card's bottom). The grid draws its
 * customer photos in a strip under the cards, so a card with a picture on
 * top (`cover`, `compact`) is the carousel's alone.
 */
export const REVIEWS_GRID_PRODUCT_IMAGES = [
  "none",
  "thumb",
] as const satisfies readonly ReviewsProductImage[]
export type ReviewsGridProductImage = (typeof REVIEWS_GRID_PRODUCT_IMAGES)[number]

/** A grid's step read forgivingly: a carousel's step the grid lacks, or anything else, is `none`. */
export function reviewsGridProductImageOf(value: unknown): ReviewsGridProductImage {
  return REVIEWS_GRID_PRODUCT_IMAGES.find((step) => step === value) ?? "none"
}
