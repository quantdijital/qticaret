import { z } from "@medusajs/framework/zod"
import { safeEqual } from "@qticaret/server-kit"

/**
 * The store's app review sign-in (adr/0094 Ek 2026-12-11 §8): App Review
 * cannot read a mailed code, so one address may take a fixed code instead.
 * Both variables or neither; unset, the gate is exactly as before. The
 * code itself is never configured: only its keyed hash, bound to the
 * address (`entryCodeHash`, `CP_HASH_KEY`), made by `cp:app-review-code`.
 * Messages name the variable, never its value.
 */
export const APP_REVIEW_ENV = {
  // The reviewer's address; compared as the gate compares (trimmed, lower-cased)
  APP_REVIEW_EMAIL: z.email().max(254).optional(),
  // The fixed code's keyed hash for that address (`cp:app-review-code`)
  APP_REVIEW_CODE_HASH: z
    .string()
    .regex(/^[0-9a-f]{64}$/, "must be the 64 hex characters cp:app-review-code prints")
    .optional(),
}

type AppReviewEnv = { [K in keyof typeof APP_REVIEW_ENV]?: string | undefined }

/** Both or neither. */
export function checkAppReviewEnv(
  env: AppReviewEnv,
  issue: (path: keyof typeof APP_REVIEW_ENV, message: string) => void
): void {
  if (env.APP_REVIEW_EMAIL !== undefined && env.APP_REVIEW_CODE_HASH === undefined) {
    issue("APP_REVIEW_CODE_HASH", "is required with APP_REVIEW_EMAIL")
  }
  if (env.APP_REVIEW_CODE_HASH !== undefined && env.APP_REVIEW_EMAIL === undefined) {
    issue("APP_REVIEW_EMAIL", "is required with APP_REVIEW_CODE_HASH")
  }
}

/** The review address's keyed hash and its fixed code's. */
export interface AppReview {
  emailHash: string
  codeHash: string
}

/** The review sign-in as configured, or null: off. */
export function appReviewOf(
  env: AppReviewEnv,
  emailHash: (email: string) => string
): AppReview | null {
  const email = env.APP_REVIEW_EMAIL
  const codeHash = env.APP_REVIEW_CODE_HASH
  if (email === undefined || codeHash === undefined) {
    return null
  }
  return { emailHash: emailHash(email), codeHash }
}

/** The fixed code's hash when `emailHash` is the review address's; null for every other address. */
export function reviewCodeHashFor(review: AppReview | null, emailHash: string): string | null {
  if (review === null) {
    return null
  }
  return safeEqual(emailHash, review.emailHash) ? review.codeHash : null
}
