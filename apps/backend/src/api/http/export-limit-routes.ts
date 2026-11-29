import { validateAndTransformQuery } from "@medusajs/framework/http"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import { StoreGetExportLimit } from "../store/carts/[id]/export-limit/validators"
import { rateLimit } from "./rate-limit"

/**
 * A foreign-currency cart's ETGB limit check (docs/24 D2-5): reads only,
 * no query taken, its own budget per shopper. Not behind a flag: with the
 * shop's setting off every cart reads as within the limits.
 */
export const EXPORT_LIMIT_ROUTES = [
  {
    matcher: "/store/carts/:id/export-limit",
    methods: ["GET" as const],
    middlewares: [
      rateLimit(() => RATE_LIMIT_PROFILES.export_limit),
      validateAndTransformQuery(StoreGetExportLimit, {}),
    ],
  },
]
