import { CP_STAFF_ROLES } from "./roles"
import type { RouteRule } from "./route-table"

/**
 * One's own push devices (adr/0094 Ek 2026-12-11): every member, about
 * themselves only (the handlers act on the caller's devices alone, another's
 * reads as not found). No step-up: a device gets only what its member's
 * role already reads in the panel, and the member's sign-in security
 * changes drop every device (api/http/sessions.ts `endAllSessions`).
 */
const ALL = CP_STAFF_ROLES
const BASE = "/admin/cp/me/push-devices"
const DEVICE = { type: "cp_push_device", param: "id" } as const

export const PUSH_ROUTES: RouteRule[] = [
  { method: "GET", path: BASE, access: ALL },
  { method: "POST", path: BASE, access: ALL, resource: { type: "cp_push_device" } },
  { method: "POST", path: `${BASE}/:id`, access: ALL, resource: DEVICE },
  { method: "DELETE", path: `${BASE}/:id`, access: ALL, resource: DEVICE },
  // Each test is a call to a push service and a buzz on a phone: its own narrow rate (push_test)
  { method: "POST", path: `${BASE}/:id/test`, access: ALL, resource: DEVICE },
]
