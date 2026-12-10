import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { hasCookie } from "@qticaret/server-kit"
import { parseEnv } from "../../lib/env"
import { sessionCookie } from "../../lib/session-cookie"
import { rejectRequest, routePath } from "./request"

/**
 * CSRF protection for cookie sessions (the shop's api/http/csrf.ts, the
 * control plane's areas only; Ek C4, L5). `sameSite: strict` already keeps
 * the cookie off cross-site requests; this is the second wall. A mutation
 * that carries the session cookie must come from an origin in its area's
 * CORS list (`/admin` ADMIN_CORS, `/auth` AUTH_CORS), and an `/admin` body
 * must be JSON (a cross-site form cannot send that), except a support
 * image's upload and a logo's or site icon's (the owner's appearance), which is its bytes typed as an image or as bytes (none
 * of them a type a cross-site form can send either). Bearer requests carry
 * no ambient credential and are not checked.
 */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"])
// adr/0061 Ek "Destek talepleri" (2026-12-01): a support image's bytes, on its own path only
const SUPPORT_IMAGE_PATH = /^\/admin\/cp\/support-requests\/[^/]+\/attachments$/
// adr/0061 Ek 2026-12-10: a logo's or the site icon's bytes, on its own three paths only
const APPEARANCE_IMAGE_PATH = /^\/admin\/cp\/appearance\/uploads\/(logo_light|logo_dark|favicon)$/
const SUPPORT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "application/octet-stream"]
// The name medusa-config gives the session cookie (`__Host-` once deployed)
const hasSessionCookie = (req: MedusaRequest): boolean =>
  hasCookie(req.headers.cookie, sessionCookie())

function originOf(value: string | undefined): string | null {
  if (value === undefined || value === "null" || !URL.canParse(value)) {
    return null
  }
  return new URL(value).origin
}

// An Origin header, "null" included, is the browser's own answer; the
// Referer stands in only when there is no Origin at all
const requestOrigin = (req: MedusaRequest): string | null =>
  req.headers.origin === undefined ? originOf(req.headers.referer) : originOf(req.headers.origin)

let allowLists: { admin: Set<string>; auth: Set<string> } | undefined

function allowList(path: string): Set<string> {
  allowLists ??= (() => {
    const env = parseEnv()
    const parse = (list: string) =>
      new Set(list.split(",").map((origin) => new URL(origin.trim()).origin))
    return { admin: parse(env.ADMIN_CORS), auth: parse(env.AUTH_CORS) }
  })()
  if (path.startsWith("/admin/")) {
    return allowLists.admin
  }
  // `/auth` and any other path a cookie reaches (none today): either list
  return path.startsWith("/auth/")
    ? allowLists.auth
    : new Set([...allowLists.admin, ...allowLists.auth])
}

const hasBody = (req: MedusaRequest): boolean =>
  Number(req.headers["content-length"] ?? 0) > 0 || req.headers["transfer-encoding"] !== undefined

export function csrfProtection(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  if (SAFE_METHODS.has(req.method) || !hasSessionCookie(req)) {
    next()
    return
  }
  const path = routePath(req)
  const origin = requestOrigin(req)
  const rejected = { type: "not_allowed", message: "errors.csrf_rejected" }
  if (origin === null || !allowList(path).has(origin)) {
    rejectRequest(req, res, 403, rejected, "csrf_origin")
    return
  }
  const type = (req.headers["content-type"] ?? "").toLowerCase()
  const image =
    (SUPPORT_IMAGE_PATH.test(path) || APPEARANCE_IMAGE_PATH.test(path)) &&
    SUPPORT_IMAGE_TYPES.some((one) => type.startsWith(one))
  if (
    path.startsWith("/admin/") &&
    hasBody(req) &&
    !type.startsWith("application/json") &&
    !image
  ) {
    rejectRequest(req, res, 403, rejected, "csrf_content_type")
    return
  }
  next()
}
