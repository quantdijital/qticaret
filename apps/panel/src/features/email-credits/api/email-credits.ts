import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { z } from "zod"
import { i18next } from "@/lib/i18n"
import { sdk } from "@/lib/sdk"

/**
 * The marketing e-mail credits (docs/27 M2) as the backend answers them
 * (`GET /admin/messaging/email-credits`): the month's allowance and what is
 * left of it, bought credits (they do not expire), the month's use, the
 * packs and the open request. Every number is the server's; the panel
 * sends a pack's id alone. `enforced` false: the shop does not send
 * through the platform's relay, the credits stop nothing and the panel
 * shows none of them. The control plane silent: `{ available: false }`.
 */

const count = z.number().int().min(0)

const packSchema = z.object({
  id: z.string(),
  name: z.string(),
  credits: count,
  /** Minor units (kuruş), the control plane's price. */
  amount: count,
  currency: z.string(),
})
export type EmailCreditPackView = z.infer<typeof packSchema>

const orderSchema = z.object({
  id: z.string(),
  pack: packSchema,
  status: z.string(),
  requested_at: z.string(),
})

export const emailCreditsSchema = z.discriminatedUnion("available", [
  z.object({ available: z.literal(false) }),
  z.object({
    available: z.literal(true),
    enforced: z.boolean(),
    /** The month's allowance left and bought credits, together. */
    remaining: count,
    plan_balance: count,
    plan_allowance: count,
    plan_period: z.string(),
    purchased_balance: count,
    used_this_month: count,
    packs: z.array(packSchema),
    pending_order: orderSchema.nullable(),
  }),
])
export type EmailCreditsAnswer = z.infer<typeof emailCreditsSchema>
export type EmailCreditsWallet = Extract<EmailCreditsAnswer, { available: true }>

export const EMAIL_CREDITS_KEY = ["messaging", "email-credits"] as const

/** Who reads them (owner, admin: `permission-rules.ts`); others never ask. */
export const mayReadEmailCredits = (role: string | null | undefined): boolean =>
  role === "owner" || role === "admin"

/** Short-lived and read again on focus: a paid pack shows without a reload. */
export const emailCreditsQuery = () =>
  queryOptions({
    queryKey: EMAIL_CREDITS_KEY,
    queryFn: async () =>
      emailCreditsSchema.parse(await sdk.client.fetch("/admin/messaging/email-credits")),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  })

/**
 * "Ek paket al": the pack's id alone. Done, a short toast says so and the
 * credits are read again (the open request shows); a refusal reads them
 * again too (a request already open, a pack gone).
 */
export function useRequestEmailPack() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (packId: string) => {
      const answer = await sdk.client.fetch<{ order?: unknown }>(
        "/admin/messaging/email-credits/orders",
        { method: "POST", body: { pack_id: packId } }
      )
      return orderSchema.parse(answer.order)
    },
    onSuccess: () => {
      toast.success(i18next.t("emailCredits.requested"))
      return client.invalidateQueries({ queryKey: EMAIL_CREDITS_KEY })
    },
    onError: () => client.invalidateQueries({ queryKey: EMAIL_CREDITS_KEY }),
  })
}

/** The first day of the month after `YYYY-MM` (an Istanbul month): when the allowance renews. */
export function renewsOn(period: string): string {
  const [year = 0, month = 0] = period.split("-").map(Number)
  const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 }
  return `${String(next.year)}-${String(next.month).padStart(2, "0")}-01`
}
