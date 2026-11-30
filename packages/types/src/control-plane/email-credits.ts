import { z } from "zod"
import { AI_CREDIT_CURRENCY, aiCreditPackSchema } from "./ai-credits"

/**
 * Marketing e-mail credits (docs/27 M2, adr/0090 §5.1): a monthly allowance
 * from the shop's package (`email_marketing_monthly`) and packs bought on
 * top. The relay takes one credit per marketing message it sends; the
 * transactional stream never takes one (fair use, a warning only). Data
 * and schemas only; the control plane and the shop both read these.
 */

export const EMAIL_CREDITS_PATHS = Object.freeze({
  /** GET: the shop's marketing credits, the packs offered, its pending request. */
  credits: "/tenant-api/v1/email/credits",
  /** POST: a top-up request for one pack (`{ pack_id, requested_by }`, as the AI one). */
  orders: "/tenant-api/v1/email/orders",
})

/** Transactional e-mail a month before the shop is warned (never stopped; docs/27 §4). */
export const EMAIL_TRANSACTIONAL_FAIR_USE = 10_000

/** The pack offered while the owner saved none (docs/27 §5.1: 10.000 e-posta = 99 TL). */
export const EMAIL_PACK_DEFAULT = Object.freeze({
  id: "email_10k",
  name: "10.000 e-posta",
  credits: 10_000,
  amount: 9_900,
  currency: AI_CREDIT_CURRENCY,
})

/** Shares of the month's allowance at which the shop's staff hear of it. */
export const EMAIL_CREDIT_WARN_RATIO = 0.8

type ObjectMaker = typeof z.strictObject
const CLOSED: ObjectMaker = z.strictObject
// The shop reads open: a field the platform adds later is dropped, not refused
const OPEN = z.object as unknown as ObjectMaker

const count = z.int().min(0).max(2_147_483_647)

const packOf = (object: ObjectMaker) => object(aiCreditPackSchema.shape)

const orderOf = (object: ObjectMaker) =>
  object({
    id: z.string().regex(/^[A-Za-z0-9_]{1,64}$/, "must be an order id"),
    pack: packOf(object),
    status: z.enum(["pending", "paid", "cancelled"]),
    requested_at: z.iso.datetime(),
  })

const statusOf = (object: ObjectMaker) =>
  object({
    /** This month's allowance left (Istanbul month `YYYY-MM`). */
    plan_balance: count,
    /** The month's whole allowance from the package (0: none). */
    plan_allowance: count,
    plan_period: z.string().regex(/^\d{4}-\d{2}$/),
    /** Bought credits left; they do not expire. */
    purchased_balance: count,
    /** Marketing messages sent this month (credits taken). */
    used_this_month: count,
    /** Transactional messages this month, and the fair-use line (a warning, never a stop). */
    transactional_this_month: count,
    transactional_fair_use: count,
    packs: z.array(packOf(object)).max(10),
    pending_order: orderOf(object).nullable(),
  })

export const emailCreditsStatusSchema = statusOf(CLOSED)
/** The same answer as a shop reads it. */
export const emailCreditsStatusReadSchema = statusOf(OPEN)
export type EmailCreditsStatus = z.infer<typeof emailCreditsStatusSchema>

export const emailCreditOrderResponseSchema = CLOSED({ order: orderOf(CLOSED) })
export const emailCreditOrderResponseReadSchema = OPEN({ order: orderOf(OPEN) })
export type EmailCreditOrder = z.infer<typeof emailCreditOrderResponseSchema>["order"]

/** Credits left in all: the month's allowance first, then bought ones. */
export const emailCreditsRemaining = (status: {
  plan_balance: number
  purchased_balance: number
}): number => status.plan_balance + status.purchased_balance
