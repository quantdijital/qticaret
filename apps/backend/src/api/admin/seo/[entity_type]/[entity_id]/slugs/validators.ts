import { z } from "@medusajs/framework/zod"
import { SLUG_MAX_LENGTH } from "../../../../../../lib/seo"

/**
 * A record's slug in another language (docs/24 §3 C3): one segment, by the
 * Turkish slug rules (checked again in the workflow); its path is built there.
 */
export const AdminPutLocaleSlug = z
  .object({
    slug: z
      .string()
      .trim()
      .min(1, { message: "seo.slug_invalid" })
      .max(SLUG_MAX_LENGTH, { message: "seo.slug_invalid" }),
  })
  .strict()
export type AdminPutLocaleSlugType = z.infer<typeof AdminPutLocaleSlug>
