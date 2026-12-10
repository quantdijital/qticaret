import { CP_STAFF_ROLES } from "./roles"
import type { RouteRule } from "./route-table"

/**
 * The panel's look (adr/0061 §1.4, Ek 2026-12-10). Every member reads it;
 * the sign-in pages read it, and its images, without a session (nothing
 * in it is anyone's: colours, choices, image ids). The owner alone uploads
 * an image and saves the look, each recorded. No step-up: it moves no
 * money and no access. Each member's own light or dark is their own.
 */
const ALL = CP_STAFF_ROLES
const OWNER = ["owner"] as const
const A = "/admin/cp/appearance"
const LOOK = { type: "cp_appearance" } as const

export const APPEARANCE_ROUTES: RouteRule[] = [
  { method: "GET", path: `${A}/public`, access: "public" },
  { method: "GET", path: `${A}/images/:id`, access: "public" },
  { method: "GET", path: A, access: ALL },
  { method: "POST", path: A, access: OWNER, resource: LOOK },
  {
    method: "POST",
    path: `${A}/uploads/:kind`,
    access: OWNER,
    resource: { type: "cp_appearance_image" },
  },
  { method: "POST", path: "/admin/cp/me/preferences", access: ALL, resource: { type: "cp_user" } },
]
