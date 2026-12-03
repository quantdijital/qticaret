import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import {
  AdminGetImportItems,
  AdminPostImportCancel,
  AdminPostImportDecision,
  AdminPostImportRetry,
  AdminPostImportScan,
  AdminPostImportStart,
  AdminPostImportStock,
} from "../admin/marketplaces/[channel]/import-validators"
import { requireUserActor } from "./actor"

type Middleware = (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => unknown

const ROOT = "/admin/marketplaces/:channel/imports"

/**
 * The product import's routes (adr/0092 Ek 2026-12-03), behind the
 * channel's gate as the catalogue's (`requireChannel`, given by
 * `marketplace-routes.ts`), for people only. Writes are the owner's and
 * admin's (adr/0040: refused to `operations` by default).
 */
export function importRoutes(requireChannel: Middleware) {
  const gated = (...middlewares: Middleware[]): Middleware[] => [
    requireChannel,
    requireUserActor,
    ...middlewares,
  ]
  return [
    {
      matcher: ROOT,
      methods: ["POST" as const],
      middlewares: gated(validateAndTransformBody(AdminPostImportScan)),
    },
    { matcher: `${ROOT}/current`, methods: ["GET" as const], middlewares: gated() },
    { matcher: `${ROOT}/:run_id`, methods: ["GET" as const], middlewares: gated() },
    {
      matcher: `${ROOT}/:run_id/items`,
      methods: ["GET" as const],
      middlewares: gated(validateAndTransformQuery(AdminGetImportItems, {})),
    },
    {
      matcher: `${ROOT}/:run_id/items`,
      methods: ["POST" as const],
      middlewares: gated(validateAndTransformBody(AdminPostImportDecision)),
    },
    {
      matcher: `${ROOT}/:run_id/start`,
      methods: ["POST" as const],
      middlewares: gated(validateAndTransformBody(AdminPostImportStart)),
    },
    {
      matcher: `${ROOT}/:run_id/cancel`,
      methods: ["POST" as const],
      middlewares: gated(validateAndTransformBody(AdminPostImportCancel)),
    },
    {
      matcher: `${ROOT}/:run_id/stock`,
      methods: ["POST" as const],
      middlewares: gated(validateAndTransformBody(AdminPostImportStock)),
    },
    {
      matcher: `${ROOT}/:run_id/retry`,
      methods: ["POST" as const],
      middlewares: gated(validateAndTransformBody(AdminPostImportRetry)),
    },
  ]
}
