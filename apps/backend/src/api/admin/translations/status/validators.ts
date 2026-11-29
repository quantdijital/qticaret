import { z } from "@medusajs/framework/zod"
import { TRANSLATION_STATUS_TYPES } from "../../../../workflows/translations/status/entities"

// A list screen's page of records at most
const MAX_IDS = 100

// A Medusa id (`prod_01…`): letters, digits and underscores
const ID = /^[A-Za-z0-9_]{1,64}$/

const entityType = z.enum(TRANSLATION_STATUS_TYPES as [string, ...string[]], {
  message: "translations.entity_type_invalid",
})

// The language is checked by the route (`translationLocaleOf`), which names the refusal
const locale = z.string().max(20)

/** `?entity_type=product&ids=prod_1,prod_2&locale=en`: these records' translation status. */
export const AdminGetTranslationStatus = z
  .object({
    entity_type: entityType,
    ids: z
      .union([z.string().max(MAX_IDS * 65), z.array(z.string().max(64)).max(MAX_IDS)])
      .transform((value) =>
        [
          ...new Set(
            (Array.isArray(value) ? value : value.split(","))
              .map((id) => id.trim())
              .filter((id) => id !== "")
          ),
        ].slice(0, MAX_IDS + 1)
      )
      .refine((ids) => ids.length > 0 && ids.length <= MAX_IDS && ids.every((id) => ID.test(id)), {
        message: "translations.ids_invalid",
      }),
    locale,
  })
  .strict()
export type AdminGetTranslationStatusType = z.infer<typeof AdminGetTranslationStatus>

/** `?locale=en&entity_type=&offset=&limit=`: counts per type and a page of incomplete records. */
export const AdminGetTranslationSummary = z
  .object({
    locale,
    entity_type: entityType.optional(),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()
export type AdminGetTranslationSummaryType = z.infer<typeof AdminGetTranslationSummary>
