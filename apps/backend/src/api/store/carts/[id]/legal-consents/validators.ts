import { z } from "@medusajs/framework/zod"
import { CONTRACT_PAYMENTS, LEGAL_KINDS } from "../../../../../lib/legal"
import { STOREFRONT_LOCALES } from "../../../../../lib/seo/locales"

// The language of the text shown (docs/24 E1); none: Turkish, as before
const locale = z.enum(STOREFRONT_LOCALES as [string, ...string[]]).optional()
// The hash of the text shown (the cart contract route's `body_hash`): required in another language
const bodyHash = z
  .string()
  .regex(/^[a-f0-9]{64}$/)
  .optional()

/** The contracts the storefront showed, by the versions it showed (adr/0041 §2). */
export const StorePostLegalConsents = z
  .object({
    documents: z
      .array(
        z
          .object({
            kind: z.enum(LEGAL_KINDS),
            version: z.number().int().positive(),
            locale,
            body_hash: bodyHash,
          })
          .strict()
      )
      .min(1)
      .max(LEGAL_KINDS.length),
  })
  .strict()
export type StorePostLegalConsentsType = z.infer<typeof StorePostLegalConsents>

/** The way to pay the shopper chose on the page, for the text only. */
export const StoreGetCartContract = z
  .object({ payment: z.enum(CONTRACT_PAYMENTS).optional() })
  .strict()
export type StoreGetCartContractType = z.infer<typeof StoreGetCartContract>
