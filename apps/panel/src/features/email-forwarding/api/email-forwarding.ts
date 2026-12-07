import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { z } from "zod"
import { errorText } from "@/lib/errors"
import { i18next } from "@/lib/i18n"
import { isReauthCancelled, withStrictReauth } from "@/lib/reauth"
import { sdk } from "@/lib/sdk"

/**
 * Free forwarding of the shop's addresses (docs/27 M6), as the backend
 * answers it (`GET /admin/messaging/email-forwarding`, the control plane's
 * view): the domain, whether its sender is verified, its MX now and the
 * record to add, on/off, the catch-all, the target addresses (masked) and
 * the routes, today's forwards against the cap. `{ available: false }`:
 * the control plane is silent; `forwarding: null`: not offered yet (no
 * sender, or receiving not set up on the platform). The panel never holds
 * a full target address after it typed one.
 */

const recordSchema = z.object({ type: z.string(), name: z.string(), value: z.string() })

const forwardingSchema = z.object({
  domain: z.string(),
  sender_ready: z.boolean(),
  mx: z.object({
    state: z.enum(["ours", "missing", "other", "unknown"]),
    records: z.array(recordSchema),
  }),
  enabled: z.boolean(),
  /** PR #582 review O-2: we turned it off (too many complaints or bounces today). */
  auto_off: z.enum(["complaints", "bounces"]).nullable().optional(),
  catch_all_target_id: z.string().nullable(),
  targets: z.array(
    z.object({
      id: z.string(),
      address_masked: z.string(),
      status: z.enum(["pending", "verified"]),
      /** Review O-1: stopped for this shop; a new code verifies it again. */
      stopped: z.enum(["bounce", "complaint"]).nullable().optional(),
    })
  ),
  routes: z.array(z.object({ id: z.string(), local_part: z.string(), target_id: z.string() })),
  daily_cap: z.number(),
  forwarded_today: z.number(),
})

export const emailForwardingSchema = z.discriminatedUnion("available", [
  z.object({ available: z.literal(false) }),
  z.object({ available: z.literal(true), forwarding: forwardingSchema.nullable() }),
])

export type EmailForwarding = z.infer<typeof forwardingSchema>
export type ForwardTarget = EmailForwarding["targets"][number]

export type ForwardingChange =
  | { action: "set"; enabled: boolean; catch_all_target_id: string | null }
  | { action: "add_target"; address: string }
  | { action: "verify_target"; target_id: string; code: string }
  | { action: "resend_code"; target_id: string }
  | { action: "remove_target"; target_id: string }
  | { action: "add_route"; local_part: string; target_id: string }
  | { action: "remove_route"; route_id: string }

export const EMAIL_FORWARDING_KEY = ["messaging", "email-forwarding"] as const

/** Who reads it (owner, admin: `permission-rules.ts`); only the owner changes it. */
export const mayReadForwarding = (role: string | null | undefined): boolean =>
  role === "owner" || role === "admin"

export const emailForwardingQuery = () =>
  queryOptions({
    queryKey: EMAIL_FORWARDING_KEY,
    queryFn: async () =>
      emailForwardingSchema.parse(await sdk.client.fetch("/admin/messaging/email-forwarding")),
    staleTime: 30_000,
  })

/**
 * One change; the answer is the new view, put in place of the old one.
 * Turning it on or off, a new target or its code, a new route: the owner
 * proves themselves again when the backend asks (428, adr/0040 §3).
 */
export function useForwardingChange(done?: (change: ForwardingChange) => void) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (change: ForwardingChange) =>
      emailForwardingSchema.parse(
        await withStrictReauth((extra) =>
          sdk.client.fetch("/admin/messaging/email-forwarding", {
            method: "POST",
            body: change,
            ...extra,
          })
        )
      ),
    onSuccess: (view, change) => {
      client.setQueryData(EMAIL_FORWARDING_KEY, view)
      done?.(change)
    },
    onError: (error) => {
      if (isReauthCancelled(error)) {
        return
      }
      toast.error(errorText(i18next.t, error))
      void client.invalidateQueries({ queryKey: EMAIL_FORWARDING_KEY })
    },
  })
}
