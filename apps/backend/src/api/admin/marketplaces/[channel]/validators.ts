import type { MedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { ISSUE_SUBJECTS, ISSUE_TRIGGERS } from "../../../../lib/marketplaces/issues"
import { attributeMapSchema } from "../../../../lib/marketplaces/mapping"
import {
  REMOTE_ID_PATTERN,
  marketplaceChannelSchema,
  remoteIdSchema,
} from "../../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../../lib/marketplaces/types"

/** `GET /admin/marketplaces/:channel/categories`: a search in the cached tree. */
export const AdminGetMarketplaceCategories = z
  .object({
    q: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
    leaf_only: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),
  })
  .strict()
export type AdminGetMarketplaceCategoriesType = z.infer<typeof AdminGetMarketplaceCategories>

/**
 * `GET /admin/marketplaces/:channel/issues`: open ones by default, a page
 * at a time; narrowed on the server by kind (`trigger`) and subject.
 */
export const AdminGetMarketplaceIssues = z
  .object({
    status: z.enum(["open", "resolved", "all"]).default("open"),
    trigger: z.enum(ISSUE_TRIGGERS).optional(),
    subject_type: z.enum(ISSUE_SUBJECTS).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
export type AdminGetMarketplaceIssuesType = z.infer<typeof AdminGetMarketplaceIssues>

/** `POST /admin/marketplaces/:channel/pause`: listings and stock stopped as they are, or stock sent as 0. */
export const AdminPostChannelPause = z
  .object({ mode: z.enum(["keep", "zero"]).default("keep") })
  .strict()
export type AdminPostChannelPauseType = z.infer<typeof AdminPostChannelPause>

/** `POST /admin/marketplaces/:channel/resume`: nothing to send. */
export const AdminPostChannelResume = z.object({}).strict()

/** `POST /admin/marketplaces/:channel/mappings/:category_id`: the whole mapping, replaced. */
export const AdminPostMarketplaceMapping = z
  .object({
    remote_category_id: remoteIdSchema,
    attribute_map: attributeMapSchema.default({}),
  })
  .strict()
export type AdminPostMarketplaceMappingType = z.infer<typeof AdminPostMarketplaceMapping>

/** A marketplace category id in a path (text, types.ts); our category id is Medusa's (`pcat_…`). */
export const REMOTE_ID = REMOTE_ID_PATTERN
export const CATEGORY_ID = /^pcat_[0-9A-Za-z]{1,40}$/

/**
 * The path's channel. `requireChannel` (api/http/marketplace-routes.ts)
 * let only a known one with a catalogue adapter through; read again here
 * so a route never runs on a name it was not meant for.
 */
export function channelOf(req: MedusaRequest): MarketplaceChannelName {
  const parsed = marketplaceChannelSchema.safeParse(req.params["channel"])
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.not_supported")
  }
  return parsed.data
}
