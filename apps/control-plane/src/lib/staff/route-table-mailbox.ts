import type { RouteRule } from "./route-table"

/**
 * The shops' requests for more mailboxes (docs/27 M7): the owner's alone,
 * as the AI top-ups (adr/0085 K11). Marking one paid or cancelling it
 * changes what a shop pays each month: proved again.
 */
const OWNER = ["owner"] as const
const ORDER = { type: "mailbox_order", param: "id" } as const

export const MAILBOX_ROUTES: RouteRule[] = [
  { method: "GET", path: "/admin/cp/mailbox-orders", access: OWNER },
  {
    method: "POST",
    path: "/admin/cp/mailbox-orders/:id/paid",
    access: OWNER,
    stepUp: true,
    resource: ORDER,
  },
  {
    method: "POST",
    path: "/admin/cp/mailbox-orders/:id/cancel",
    access: OWNER,
    stepUp: true,
    resource: ORDER,
  },
]
