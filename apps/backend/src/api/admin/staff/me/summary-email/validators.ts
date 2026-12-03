import { z } from "@medusajs/framework/zod"

/** One's own summary e-mail: on or off, and its language; at least one of them. */
export const AdminPostMySummaryEmail = z
  .object({
    subscribed: z.boolean().optional(),
    locale: z.enum(["tr", "en"]).optional(),
  })
  .strict()
  .refine((body) => body.subscribed !== undefined || body.locale !== undefined, {
    message: "summary_email.nothing_to_save",
  })

export type AdminPostMySummaryEmailType = z.infer<typeof AdminPostMySummaryEmail>

/** A sample to oneself: the daily or the weekly one. */
export const AdminPostMySummaryEmailTest = z
  .object({ kind: z.enum(["daily", "weekly"]).default("daily") })
  .strict()

export type AdminPostMySummaryEmailTestType = z.infer<typeof AdminPostMySummaryEmailTest>
