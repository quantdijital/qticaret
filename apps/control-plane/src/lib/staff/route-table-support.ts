import { CP_STAFF_ROLES } from "./roles"
import type { RouteRule } from "./route-table"

/**
 * The support desk (adr/0061 Ek "Destek talepleri"). Every role reads the
 * requests (a shop's owner's words: a thread's read is recorded); owner,
 * operator and finance answer, note, assign, close and reopen (payment and
 * invoice questions are finance's). No step-up: nothing here moves money or
 * access. Each change is recorded against the request.
 */
const ALL = CP_STAFF_ROLES
const ANSWER = ["owner", "operator", "finance"] as const
const REQUEST = { type: "support_request", param: "id" } as const
const S = "/admin/cp/support-requests"

export const SUPPORT_ROUTES: RouteRule[] = [
  // Review I2: the inbox names shops' owners and their subjects: its read is recorded
  { method: "GET", path: S, access: ALL, auditRead: true },
  { method: "GET", path: `${S}/summary`, access: ALL },
  // Review L1: the staff list is for who assigns
  { method: "GET", path: `${S}/assignees`, access: ANSWER },
  { method: "GET", path: `${S}/:id`, access: ALL, resource: REQUEST, auditRead: true },
  // 2026-12-01: an image of the request, read as its thread is (that read is the recorded one)
  {
    method: "GET",
    path: `${S}/:id/attachments/:attachment_id`,
    access: ALL,
    resource: REQUEST,
  },
  ...["/messages", "/attachments", "/assign", "/close", "/reopen", "/read"].map(
    (action): RouteRule => ({
      method: "POST",
      path: `${S}/:id${action}`,
      access: ANSWER,
      resource: REQUEST,
    })
  ),
]
