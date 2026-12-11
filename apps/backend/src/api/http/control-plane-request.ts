import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { verifySignedRequest } from "@qticaret/server-kit"
import type { NonceStore, SignedRequestErrorCode } from "@qticaret/server-kit"
import { controlPlaneConfig } from "../../lib/control-plane/config"
import { controlPlaneNonces } from "../../lib/control-plane/nonces"
import { errorSummary, logger } from "../../lib/logging"
import { rejectRequest } from "./reject"
import { requestTarget } from "./request-path"

/**
 * A request the control plane signed to this shop (adr/0061 §3.2; the
 * one-step sign-in, adr/0094 Ek 2026-12-11b): `QT-ED25519-V1` over the
 * method, the request target, the tenant, the time, a nonce, the key id
 * and the exact JSON bytes received, against the keys the shop trusts
 * (`CONTROL_PLANE_PUBLIC_KEYS`). Nothing else authenticates such a route.
 *
 * - unmanaged (no keys): 404 `control_plane.unmanaged`
 * - a body that is not JSON, or none kept: 400
 * - malformed, stale or replayed: 401 under its code; an unknown key and
 *   a wrong signature alike `signature.invalid` (no key is told apart)
 * - signed, but for another shop: 403 `control_plane.wrong_tenant`
 * - the nonce store failing: 503, never let through
 */

const REFUSALS: Readonly<Record<SignedRequestErrorCode, string>> = {
  "signature.missing_header": "signature.malformed",
  "signature.malformed": "signature.malformed",
  "signature.stale": "signature.stale",
  "signature.unknown_key": "signature.invalid",
  "signature.invalid": "signature.invalid",
  "signature.replayed": "signature.replayed",
}

/** The JSON body's bytes as the body parser kept them (`preserveRawBody`); null otherwise. */
export function rawJsonBodyOf(req: MedusaRequest): Buffer | null {
  const type = (req.headers["content-type"] ?? "").toLowerCase()
  if (type.split(";")[0]?.trim() !== "application/json") {
    return null
  }
  const raw: unknown = (req as { rawBody?: unknown }).rawBody
  return Buffer.isBuffer(raw) ? raw : typeof raw === "string" ? Buffer.from(raw, "utf8") : null
}

export interface ControlPlaneRequestOptions {
  env?: NodeJS.ProcessEnv
  nonces?: () => NonceStore
  now?: () => number
}

export function requireControlPlaneRequest(options: ControlPlaneRequestOptions = {}) {
  const nonces = options.nonces ?? controlPlaneNonces
  return async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    const config = controlPlaneConfig(options.env)
    if (!config.managed) {
      rejectRequest(
        req,
        res,
        404,
        { type: "not_found", message: "control_plane.unmanaged" },
        "control_plane_unmanaged"
      )
      return
    }
    const body = rawJsonBodyOf(req)
    if (body === null) {
      rejectRequest(
        req,
        res,
        400,
        { type: "invalid_data", message: "errors.invalid_request" },
        "body_not_json"
      )
      return
    }
    let result: Awaited<ReturnType<typeof verifySignedRequest>>
    try {
      result = await verifySignedRequest(
        { method: req.method, path: requestTarget(req), headers: req.headers, body },
        {
          // Any of the control plane's keys; the shop the request names is checked after
          publicKey: (kid) => config.publicKeys.get(kid),
          nonces: nonces(),
          ...(options.now ? { now: options.now } : {}),
        }
      )
    } catch (error) {
      logger.error({ event: "control_plane.request_verify_failed", err: errorSummary(error) })
      rejectRequest(
        req,
        res,
        503,
        { type: "unavailable", message: "control_plane.unavailable" },
        "control_plane_verify_failed"
      )
      return
    }
    if (!result.ok) {
      rejectRequest(
        req,
        res,
        401,
        { type: "unauthorized", message: REFUSALS[result.code] },
        result.code
      )
      return
    }
    if (config.tenantId === null || result.tenantId !== config.tenantId) {
      rejectRequest(
        req,
        res,
        403,
        { type: "not_allowed", message: "control_plane.wrong_tenant" },
        "control_plane_wrong_tenant"
      )
      return
    }
    next()
  }
}
