import type { MedusaContainer } from "@medusajs/framework/types"
import type { SourceReview, StepProblem, StepProgress } from "../../lib/migration/types"
import { readsAsLink } from "../../lib/text/link-like"
import { MIGRATION_MODULE } from "../../modules/migration"
import type MigrationModuleService from "../../modules/migration/service"
import type { RememberedItem } from "../../modules/migration/service"
import { PRODUCT_REVIEWS_MODULE } from "../../modules/product-reviews"
import type ProductReviewsModuleService from "../../modules/product-reviews/service"
import { authorNameOf } from "../customers/reviews"

type Container = Pick<MedusaContainer, "resolve">

const BATCH = 200

export interface ReviewCounts {
  read: number
  /** Added (would be, in a dry run). */
  created: number
  /** Moved by a run before. */
  found: number
  skipped: number
  /** Added with the old platform's verified-purchase flag (would be). */
  verified: number
  /** Moved before, their flag set again from the source (would be). */
  marked: number
}

/** "Ayşe Yılmaz" as the storefront names an author: "Ayşe Y.". */
function authorOf(author: string | null): string {
  const parts = (author ?? "").trim().split(/\s+/).filter(Boolean)
  return authorNameOf({
    first_name: parts.length > 1 ? parts.slice(0, -1).join(" ") : (parts[0] ?? null),
    last_name: parts.length > 1 ? (parts.at(-1) ?? null) : null,
  })
}

const emailKey = (email: string) => email.trim().toLowerCase()

/** An audit entry of the run's (`migration.<action>`). */
type ReviewAudit = (action: string, changes: Record<string, unknown>) => Promise<void>

/**
 * Reviews a run moved before, their old platform's verified-purchase flag
 * set from the source again where it says one and the row differs: a shop
 * that moved its reviews before the flag was read gets the marks by
 * running the move again with its file. Only the flag changes (the text,
 * the status and the shop's reply stay); one its customer wrote again
 * here is left alone. How many would change, or did; each changed one by
 * its source key in the audit log (`migration.reviews_verified`), since the
 * mark shows on a published review without staff seeing it again.
 */
async function refreshVerified(
  service: ProductReviewsModuleService,
  marks: readonly { source_ref: string; verified: boolean }[],
  apply: boolean,
  audit: ReviewAudit | undefined
): Promise<number> {
  if (marks.length === 0) {
    return 0
  }
  const rows = await service.listProductReviews(
    { source_ref: marks.map((mark) => mark.source_ref), origin: "migration" },
    { select: ["source_ref", "source_verified"], take: null }
  )
  const now = new Map(rows.map((row) => [row.source_ref ?? "", row.source_verified]))
  const changed = marks.filter(
    (mark) => now.has(mark.source_ref) && now.get(mark.source_ref) !== mark.verified
  )
  if (apply && changed.length > 0) {
    const refs = (verified: boolean) =>
      changed.filter((mark) => mark.verified === verified).map((mark) => mark.source_ref)
    const done = await service.markSourceVerified({
      verified: refs(true),
      unverified: refs(false),
    })
    // A batch is at most 200 reviews: the keys fit one entry
    await audit?.("reviews_verified", { set: refs(true), cleared: refs(false) })
    return done
  }
  return changed.length
}

/**
 * The old site's reviews here (F14, adr/0042): each to the product it
 * moved as, dated as it was written, its author named as the storefront
 * names one, and tied to the customer it moved as where the source names
 * them (so an erasure reaches it). Every rating moves, low ones too: the
 * shop's reviews are shown unpicked. One the old site was still holding
 * back waits here for the shop. A product that did not move takes none;
 * a second review by one customer of one product is left out. The old
 * platform's verified-purchase flag moves with it, and is set again on
 * one moved before. A dry run counts the products the run would move as
 * moved.
 */
export async function migrateReviews(
  container: Container,
  source: string,
  reviews: readonly SourceReview[],
  sourceProducts: ReadonlySet<string>,
  customerIds: ReadonlyMap<string, string>,
  apply: boolean,
  progress: StepProgress,
  audit?: ReviewAudit
): Promise<{ counts: ReviewCounts; problems: StepProblem[] }> {
  const migration = container.resolve<MigrationModuleService>(MIGRATION_MODULE)
  const service = container.resolve<ProductReviewsModuleService>(PRODUCT_REVIEWS_MODULE)
  const counts: ReviewCounts = {
    read: reviews.length,
    created: 0,
    found: 0,
    skipped: 0,
    verified: 0,
    marked: 0,
  }
  const refOf = (review: SourceReview) => `${source} ${review.source_key}`
  const problems: StepProblem[] = []
  // A customer's review of a product, by either key: one per pair
  const taken = new Set<string>()
  for (let start = 0; start < reviews.length; start += BATCH) {
    const batch = reviews.slice(start, start + BATCH)
    const [before, products] = await Promise.all([
      migration.targetsOf(
        source,
        "review",
        batch.map((review) => review.source_key)
      ),
      migration.targetsOf(source, "product", [
        ...new Set(batch.map((review) => review.product_source_key)),
      ]),
    ])
    const productOf = (review: SourceReview) => products.get(review.product_source_key)?.target_id
    const customerOf = (review: SourceReview) =>
      review.customer_email ? (customerIds.get(emailKey(review.customer_email)) ?? null) : null
    const linked = batch.filter((review) => productOf(review) && customerOf(review))
    const existing = linked.length
      ? await service.listProductReviews(
          {
            product_id: [...new Set(linked.map((review) => productOf(review) ?? ""))],
            customer_id: [...new Set(linked.map((review) => customerOf(review) ?? ""))],
          },
          { select: ["product_id", "customer_id"], take: null }
        )
      : []
    for (const row of existing) {
      taken.add(`${row.product_id}/${row.customer_id ?? ""}`)
    }
    const skipped: RememberedItem[] = []
    const fresh: { review: SourceReview; productId: string; customerId: string | null }[] = []
    const marks: { source_ref: string; verified: boolean }[] = []
    for (const review of batch) {
      if (before.get(review.source_key)?.status === "done") {
        counts.found += 1
        if (review.verified_purchase !== null) {
          marks.push({ source_ref: refOf(review), verified: review.verified_purchase })
        }
        continue
      }
      const productId = productOf(review) ?? null
      // A dry run made no product: one this run would move counts as moved
      const moves = productId !== null || (!apply && sourceProducts.has(review.product_source_key))
      if (!moves) {
        skipped.push({
          source_key: review.source_key,
          target_id: null,
          status: "skipped",
          error_code: "migration.review_product_missing",
        })
        continue
      }
      const customerId = customerOf(review)
      const pair = `${productId ?? review.product_source_key}/${customerId ?? ""}`
      if (customerId && taken.has(pair)) {
        skipped.push({
          source_key: review.source_key,
          target_id: null,
          status: "skipped",
          error_code: "migration.review_duplicate",
        })
        continue
      }
      if (customerId) {
        taken.add(pair)
      }
      fresh.push({ review, productId: productId ?? "", customerId })
    }
    counts.skipped += skipped.length
    problems.push(
      ...skipped.map((item) => ({ source_key: item.source_key, key: item.error_code ?? "" }))
    )
    counts.created += fresh.length
    counts.verified += fresh.filter(({ review }) => review.verified_purchase === true).length
    counts.marked += await refreshVerified(service, marks, apply, audit)
    if (apply) {
      const ids = await service.addMigratedReviews(
        fresh.map(({ review, productId, customerId }) => ({
          source_ref: refOf(review),
          product_id: productId,
          customer_id: customerId,
          rating: review.rating,
          title: review.title,
          body: review.body,
          author_name: authorOf(review.author),
          has_link: readsAsLink(`${review.title ?? ""} ${review.body}`),
          published: review.published,
          source_verified: review.verified_purchase === true,
          created_at: review.created_at,
        }))
      )
      await migration.remember(source, "review", [
        ...fresh.map(({ review }, index) => ({
          source_key: review.source_key,
          target_id: ids[index] ?? null,
          status: "done" as const,
        })),
        ...skipped,
      ])
    }
    await progress(start + batch.length, reviews.length)
  }
  return { counts, problems }
}
