import { z } from "@medusajs/framework/zod"
import { MAX_MANUAL_CENTS } from "../../../../../lib/exchange-rates/manual"

/**
 * A variant's hand-set international price (docs/24 §3 D2-1): whole
 * cents (2999 is 29.99), never zero, in the currency it is meant for
 * (checked against the settings' on the server).
 */
export const AdminPostForeignPrice = z
  .object({
    currency_code: z
      .string()
      .regex(/^[a-zA-Z]{3}$/)
      .transform((code) => code.toLowerCase()),
    amount: z.number().int().positive().max(MAX_MANUAL_CENTS),
  })
  .strict()
export type AdminPostForeignPriceType = z.infer<typeof AdminPostForeignPrice>

/** Clearing names the currency too: the hand-set price of another one is not removed by mistake. */
export const AdminDeleteForeignPrice = z
  .object({
    currency_code: z
      .string()
      .regex(/^[a-zA-Z]{3}$/)
      .transform((code) => code.toLowerCase()),
  })
  .strict()
export type AdminDeleteForeignPriceType = z.infer<typeof AdminDeleteForeignPrice>
